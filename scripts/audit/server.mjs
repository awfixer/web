import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";

const ROOT = resolve(import.meta.dirname, "../..");

async function isReachable(url) {
  try {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });
    await response.body?.cancel();
    return response.status < 500;
  } catch {
    return false;
  }
}

function killTree(child) {
  if (!child || child.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => resolve();
    child.once("exit", done);
    try {
      if (process.platform !== "win32") process.kill(-child.pid, "SIGTERM");
      else child.kill();
    } catch {
      child.kill();
    }
    setTimeout(() => {
      try {
        if (process.platform !== "win32") process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // Already exited.
      }
      resolve();
    }, 2000);
  });
}

async function waitFor(url, child, timeoutMs = 45_000, spawnErrorOf = null) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const spawnError = spawnErrorOf?.();
    if (spawnError) {
      throw new Error(`Preview server failed to start: ${spawnError.message}`);
    }
    if (child && child.exitCode !== null) {
      throw new Error(`Preview server exited early with code ${child.exitCode}`);
    }
    if (await isReachable(url)) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

// Local `vite preview` serves uncompressed responses; Cloudflare's edge
// serves brotli/gzip. Mirror the edge compression so Lighthouse's simulated
// network measures transfer sizes the way production does.
async function startCompressionProxy(upstream) {
  const upstreamHost = new URL(upstream).host;
  const server = createServer(async (request, response) => {
    try {
      const headers = {
        ...request.headers,
        host: upstreamHost,
        "accept-encoding": "identity",
      };
      // Forward the request body too — the proxy fronts every audited
      // request, so form posts and server-function calls must survive it.
      const hasBody = request.method !== "GET" && request.method !== "HEAD";
      const upstreamResponse = await fetch(upstream + request.url, {
        method: request.method,
        headers,
        redirect: "manual",
        ...(hasBody ? { body: request, duplex: "half" } : {}),
      });
      let body = Buffer.from(await upstreamResponse.arrayBuffer());
      const responseHeaders = {};
      // getSetCookie() keeps multiple cookies from being merged into one
      // malformed header by the forEach iteration below.
      const setCookies = upstreamResponse.headers.getSetCookie?.() ?? [];
      upstreamResponse.headers.forEach((value, key) => {
        if (
          ["set-cookie", "content-encoding", "content-length", "transfer-encoding", "connection"].includes(key)
        ) {
          return;
        }
        responseHeaders[key] = value;
      });
      if (setCookies.length > 0) {
        responseHeaders["set-cookie"] = setCookies;
      }
      const contentType = String(responseHeaders["content-type"] || "");
      if (/text|javascript|json|css|svg|xml/.test(contentType) && body.length > 200) {
        const accepted = String(request.headers["accept-encoding"] || "");
        if (accepted.includes("br")) {
          body = brotliCompressSync(body, {
            params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5 },
          });
          responseHeaders["content-encoding"] = "br";
          responseHeaders.vary = "Accept-Encoding";
        } else if (accepted.includes("gzip")) {
          body = gzipSync(body, { level: 6 });
          responseHeaders["content-encoding"] = "gzip";
          responseHeaders.vary = "Accept-Encoding";
        }
      }
      responseHeaders["content-length"] = String(body.length);
      response.writeHead(upstreamResponse.status, responseHeaders);
      response.end(request.method === "HEAD" ? undefined : body);
    } catch (error) {
      response.writeHead(502, { "content-type": "text/plain" });
      response.end(String(error));
    }
  });

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections?.();
      }),
  };
}

/**
 * Uses AUDIT_URL when provided, otherwise starts `vite preview` on
 * AUDIT_PORT (default 4173) against the existing build output. Both are
 * fronted with the brotli/gzip proxy so budgets are measured the same way
 * in either mode.
 */
export async function ensureServer() {
  const explicitUrl = process.env.AUDIT_URL;
  if (explicitUrl) {
    const upstream = explicitUrl.replace(/\/+$/, "");
    await waitFor(`${upstream}/robots.txt`, null);
    const proxy = await startCompressionProxy(upstream);
    return {
      url: proxy.url,
      stop: async () => {
        await proxy.close();
      },
    };
  }

  if (!existsSync(resolve(ROOT, ".cloudflare/output/v1"))) {
    throw new Error(
      "No build output found. Run `bun run build` before the audit (or pass AUDIT_URL).",
    );
  }

  const port = Number(process.env.AUDIT_PORT || 4173);
  const previewUrl = `http://localhost:${port}`;
  let child = null;
  if (!(await isReachable(previewUrl))) {
    child = spawn(
      process.env.NODE_BINARY || "node",
      [resolve(ROOT, "node_modules/vite/bin/vite.js"), "preview", "--port", String(port)],
      {
        cwd: ROOT,
        env: {
          ...process.env,
          // Local preview needs every secret binding to exist; Access creds are
          // only used by the Worker when it actually calls Medusa.
          CF_ACCESS_CLIENT_ID: process.env.CF_ACCESS_CLIENT_ID || "local",
          CF_ACCESS_CLIENT_SECRET: process.env.CF_ACCESS_CLIENT_SECRET || "local",
        },
        stdio: ["ignore", "pipe", "pipe"],
        detached: process.platform !== "win32",
      },
    );
    let logs = "";
    let spawnError = null;
    child.stdout?.on("data", (chunk) => (logs += chunk));
    child.stderr?.on("data", (chunk) => (logs += chunk));
    // A failed spawn (no node binary) emits "error" but leaves exitCode null,
    // which waitFor would otherwise report as a plain timeout.
    child.on("error", (error) => {
      spawnError = error;
    });

    try {
      await waitFor(`${previewUrl}/robots.txt`, child, 45_000, () => spawnError);
    } catch (error) {
      killTree(child);
      throw new Error(`${error.message}\n${spawnError ?? ""}\n${logs.slice(-2000)}`);
    }
  }

  let proxy;
  try {
    proxy = await startCompressionProxy(previewUrl);
  } catch (error) {
    // Don't orphan the preview child when the proxy can't bind.
    if (child) await killTree(child);
    throw error;
  }
  return {
    url: proxy.url,
    stop: async () => {
      await proxy.close();
      if (child) {
        await killTree(child);
      }
    },
  };
}
