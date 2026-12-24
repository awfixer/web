import type { APIEvent, APIHandler } from "filesystem-routing/api";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

type StartModule = typeof import("../api/discord/role-connection/start");
type CallbackModule = typeof import("../api/discord/role-connection/callback");

let start: StartModule;
let callback: CallbackModule;

async function loadRoutes(
  overrides: Record<string, string | undefined> = {},
): Promise<void> {
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
  const resolved: Record<string, string | undefined> = {
    DISCORD_CLIENT_ID: undefined,
    DISCORD_CLIENT_SECRET: undefined,
    DISCORD_ROLE_TOKEN_KEY: undefined,
    ...overrides,
  };
  for (const [key, value] of Object.entries(resolved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
  const startModule = await import("../api/discord/role-connection/start");
  const callbackModule = await import("../api/discord/role-connection/callback");
  start = { GET: startModule.GET };
  callback = { GET: callbackModule.GET };
}

beforeAll(() => {
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
});

beforeEach(async () => {
  await loadRoutes();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(() => {
  delete process.env.DATABASE_URL;
  delete process.env.DISCORD_CLIENT_ID;
  delete process.env.DISCORD_CLIENT_SECRET;
  delete process.env.DISCORD_ROLE_TOKEN_KEY;
});

function apiEvent(request: Request): APIEvent {
  // APIHandler receives the request event; these handlers only read request.
  return { request };
}

async function respond(handler: APIHandler, request: Request): Promise<Response> {
  const result = await handler(apiEvent(request));
  if (!(result instanceof Response)) {
    throw new Error("API handler did not return a Response");
  }
  return result;
}

describe("verify OAuth start route", () => {
  it("redirects to a clear result error when Discord is not configured", async () => {
    const response = await respond(start.GET, new Request("https://verify.acw.rest/start?utm_source=discord"));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://verify.acw.rest/?result=error&code=not_configured",
    );
  });

  it("sets an HttpOnly state cookie and redirects to Discord OAuth", async () => {
    await loadRoutes({
      DISCORD_CLIENT_ID: "123456789012345678",
      DISCORD_CLIENT_SECRET: "secret",
      DISCORD_ROLE_TOKEN_KEY: "test-discord-role-token-key-0123456789abcdef",
    });
    const response = await respond(start.GET, new Request("https://verify.acw.rest/start?utm_source=discord"));
    expect(response.status).toBe(302);
    const location = new URL(response.headers.get("location")!);
    expect(location.origin + location.pathname).toBe(
      "https://discord.com/oauth2/authorize",
    );
    expect(location.searchParams.get("scope")).toBe(
      "identify role_connections.write",
    );
    expect(location.searchParams.get("redirect_uri")).toBe(
      "https://acw.rest/auth/discord/callback",
    );
    expect(location.searchParams.get("client_id")).toBe("123456789012345678");
    const state = location.searchParams.get("state");
    expect(state).toMatch(/^[0-9a-f]{64}$/);
    const cookie = response.headers.get("set-cookie")!;
    expect(cookie).toContain(`acw_discord_role_state=${state}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Max-Age=600");
    expect(cookie).toContain("Domain=.acw.rest");
  });
});

describe("verify OAuth callback route", () => {
  it("maps an access_denied provider error and clears the state cookie", async () => {
    const response = await respond(callback.GET,
        new Request(
          "https://verify.acw.rest/callback?error=access_denied&state=abc",
        ),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://verify.acw.rest/?result=error&code=denied",
    );
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("rejects a callback with no matching state cookie before any token exchange", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const response = await respond(callback.GET,
        new Request(
          "https://verify.acw.rest/callback?code=code123&state=expected",
          { headers: { cookie: "acw_discord_role_state=other" } },
        ),
    );
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://verify.acw.rest/?result=error&code=state",
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects a callback with a missing code", async () => {
    const response = await respond(callback.GET,
        new Request("https://verify.acw.rest/callback?state=expected", {
          headers: { cookie: "acw_discord_role_state=expected" },
        }),
    );
    expect(response.headers.get("location")).toBe(
      "https://verify.acw.rest/?result=error&code=state",
    );
  });
});
