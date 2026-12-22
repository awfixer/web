import { afterEach, describe, expect, it, vi } from "vitest";
import { handleRequest, type Env } from "../src/app";
import { createTestSigner, type TestSigner } from "./helpers";

const ORIGIN_URL = "https://kingdombot.fly.dev";
const TIMESTAMP = "1700000000";

interface SignedRequestOptions {
  body?: string;
  timestamp?: string;
  signature?: string;
}

async function signedInteractionRequest(
  signer: TestSigner,
  payload: unknown,
  options: SignedRequestOptions = {},
): Promise<Request> {
  const body = options.body ?? JSON.stringify(payload);
  const timestamp = options.timestamp ?? TIMESTAMP;
  const signature = options.signature ?? (await signer.sign(timestamp, body));

  return new Request("https://edge.example/interactions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-signature-ed25519": signature,
      "x-signature-timestamp": timestamp,
    },
    body,
  });
}

function envFor(signer: TestSigner, overrides: Partial<Env> = {}): Env {
  return {
    DISCORD_PUBLIC_KEY: signer.publicKeyHex,
    ORIGIN_URL,
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("GET endpoints", () => {
  it("reports health and configuration state", async () => {
    const signer = await createTestSigner();
    const response = await handleRequest(
      new Request("https://edge.example/health"),
      envFor(signer),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      status: "ok",
      service: "kingdombot-edge",
      configured: {
        discord_public_key: true,
        origin_url: true,
      },
    });
  });

  it("returns 404 for unknown routes without an origin", async () => {
    const response = await handleRequest(
      new Request("https://edge.example/nope"),
      {},
    );

    expect(response.status).toBe(404);
  });

  it("proxies the status page and static assets to the Fly origin", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(`proxied ${String(input)}`, {
          status: 200,
          headers: { "content-type": "text/html; charset=utf-8" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(
      new Request("https://discordbot.acw.rest/", {
        headers: { accept: "text/html" },
      }),
      { ORIGIN_URL: `${ORIGIN_URL}/` },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.text()).resolves.toBe(`proxied ${ORIGIN_URL}/`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("GET");
    expect(new Headers(init.headers).get("accept")).toBe("text/html");
  });
});

describe("POST /interactions", () => {
  it("answers a valid PING at the edge without calling the origin", async () => {
    const signer = await createTestSigner();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(
      await signedInteractionRequest(signer, { type: 1 }),
      envFor(signer, { ORIGIN_URL: undefined }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ type: 1 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 401 for an invalid signature", async () => {
    const signer = await createTestSigner();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(
      await signedInteractionRequest(
        signer,
        { type: 1 },
        { signature: "0".repeat(128) },
      ),
      envFor(signer),
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid request signature.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 401 for a tampered body", async () => {
    const signer = await createTestSigner();
    const timestamp = TIMESTAMP;
    const original = JSON.stringify({ type: 1 });
    const signature = await signer.sign(timestamp, original);

    const request = await signedInteractionRequest(
      signer,
      { type: 2, data: { name: "ping" } },
      { body: JSON.stringify({ type: 2, data: { name: "ping" } }), signature },
    );

    const response = await handleRequest(request, envFor(signer));
    expect(response.status).toBe(401);
  });

  it("returns 503 when DISCORD_PUBLIC_KEY is missing", async () => {
    const signer = await createTestSigner();
    const response = await handleRequest(
      await signedInteractionRequest(signer, { type: 1 }),
      envFor(signer, { DISCORD_PUBLIC_KEY: undefined }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Discord interactions are not configured.",
    });
  });

  it("returns 400 for invalid JSON with a valid signature", async () => {
    const signer = await createTestSigner();
    const response = await handleRequest(
      await signedInteractionRequest(signer, undefined, { body: "not json" }),
      envFor(signer),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Invalid JSON payload.",
    });
  });

  it("returns 503 when the origin is not configured for a command", async () => {
    const signer = await createTestSigner();
    const response = await handleRequest(
      await signedInteractionRequest(signer, {
        type: 2,
        data: { name: "ping" },
      }),
      envFor(signer, { ORIGIN_URL: undefined }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Fly origin is not configured.",
    });
  });

  it("forwards a verified interaction to the Fly origin unchanged", async () => {
    const signer = await createTestSigner();
    const payload = { type: 2, data: { name: "ping" } };
    const body = JSON.stringify(payload);
    const request = await signedInteractionRequest(signer, payload, { body });
    const signature = request.headers.get("x-signature-ed25519");

    const upstreamBody = JSON.stringify({
      type: 4,
      data: { content: "Pong!" },
    });

    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(upstreamBody, {
          status: 200,
          headers: { "content-type": "application/json" },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(request, envFor(signer));

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual({
      type: 4,
      data: { content: "Pong!" },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ORIGIN_URL}/api/discord/interactions`);
    expect(init.method).toBe("POST");

    const headers = new Headers(init.headers);
    expect(headers.get("x-signature-ed25519")).toBe(signature);
    expect(headers.get("x-signature-timestamp")).toBe(TIMESTAMP);
    expect(headers.get("content-type")).toBe("application/json");
    expect(new TextDecoder().decode(init.body as ArrayBuffer)).toBe(body);
  });

  it("returns 502 when the origin request fails", async () => {
    const signer = await createTestSigner();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("network down");
      }),
    );

    const response = await handleRequest(
      await signedInteractionRequest(signer, {
        type: 2,
        data: { name: "ping" },
      }),
      envFor(signer),
    );

    expect(response.status).toBe(502);
    await expect(response.json()).resolves.toEqual({
      error: "Origin request failed.",
    });
  });

  it("returns 504 when the origin times out", async () => {
    const signer = await createTestSigner();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const error = new Error("timed out");
        error.name = "TimeoutError";
        throw error;
      }),
    );

    const response = await handleRequest(
      await signedInteractionRequest(signer, {
        type: 2,
        data: { name: "ping" },
      }),
      envFor(signer),
    );

    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toEqual({
      error: "Origin timed out.",
    });
  });
});

describe("origin pages and OAuth callbacks", () => {
  it("proxies OAuth callback GET requests with query and cookies to the Fly origin", async () => {
    const fetchMock = vi.fn(
      async (input: RequestInfo | URL, _init?: RequestInit) =>
        new Response(`proxied ${String(input)}`, {
          status: 302,
          headers: {
            location: "https://dash.acw.rest/connections?linked=spotify",
          },
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(
      new Request("https://discordbot.acw.rest/auth/spotify/callback?code=a&state=b", {
        headers: { accept: "text/html", cookie: "better-auth.session_token=abc" },
      }),
      { ORIGIN_URL },
    );

    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://dash.acw.rest/connections?linked=spotify",
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${ORIGIN_URL}/auth/spotify/callback?code=a&state=b`);
    expect(init.method).toBe("GET");
    expect(init.redirect).toBe("manual");
    const headers = new Headers(init.headers);
    expect(headers.get("cookie")).toBe("better-auth.session_token=abc");
    expect(headers.get("x-kingdombot-edge")).toBe("1");
  });

  it("does not proxy non-interaction POSTs", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const response = await handleRequest(
      new Request("https://discordbot.acw.rest/auth/spotify/callback", {
        method: "POST",
      }),
      { ORIGIN_URL },
    );

    expect(response.status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 504 when the origin times out", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        const error = new Error("timed out");
        error.name = "TimeoutError";
        throw error;
      }),
    );

    const response = await handleRequest(
      new Request("https://discordbot.acw.rest/"),
      { ORIGIN_URL },
    );

    expect(response.status).toBe(504);
    await expect(response.json()).resolves.toEqual({
      error: "Origin timed out.",
    });
  });
});
