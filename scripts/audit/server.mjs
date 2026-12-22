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

async function waitFor(url, child, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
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
  const server = createServer(async (request, response) => {
    try {
      const headers = { ...request.headers, host: new URL(upstream).host, "accept-encoding": "identity" };
      const upstreamResponse = await fetch(upstream + request.url, {
        method: request.method,
        headers,
        redirect: "manual",
      });
      let body = Buffer.from(await upstreamResponse.arrayBuffer());
      const responseHeaders = {};
      upstreamResponse.headers.forEach((value, key) => {
        if (["content-encoding", "content-length", "transfer-encoding", "connection"].includes(key)) return;
        responseHeaders[key] = value;
      });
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
 * AUDIT_PORT (default 4173) against the existing build output and fronts it
 * with a brotli/gzip proxy.
 */
export async function ensureServer() {
  const explicitUrl = process.env.AUDIT_URL;
  if (explicitUrl) {
    const url = explicitUrl.replace(/\/+$/, "");
    await waitFor(`${url}/robots.txt`, null);
    return { url, stop: async () => {} };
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
    child.stdout?.on("data", (chunk) => (logs += chunk));
    child.stderr?.on("data", (chunk) => (logs += chunk));

    try {
      await waitFor(`${previewUrl}/robots.txt`, child);
    } catch (error) {
      killTree(child);
      throw new Error(`${error.message}\n${logs.slice(-2000)}`);
    }
  }

  const proxy = await startCompressionProxy(previewUrl);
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
