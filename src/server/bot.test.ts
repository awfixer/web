/**
 * Contract test for the signed Worker → bot API envelope (src/server/bot.ts
 * `botApi`). The consumer is bot/lib/kingdombot_web/plugs/bot_service_auth.ex:
 * the canonical string `timestamp\nmethod\npath\ndiscordId` (plus
 * `\n<sha256(body)>` when a body is present) is the shared contract, and the
 * Worker and Phoenix sides must change together.
 *
 * The expected signatures are computed here with an INDEPENDENT node:crypto
 * implementation — never the production helper — so a drift in the signing
 * code fails loudly instead of matching itself.
 */
import { createHash, createHmac } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const SECRET = "test-bot-secret-0123456789abcdef0123456789";
const BASE = "https://bot.example.test";
const NOW_SECONDS = 1_750_000_000;
const FIXEMARK = "2025-06-15T15:06:40.000Z";

type BotModule = typeof import("./bot");

let bot: BotModule;

/** Sets env (deleting keys passed as undefined), resets modules, imports fresh. */
async function loadBot(overrides: Record<string, string | undefined> = {}) {
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
  const resolved: Record<string, string | undefined> = {
    BOT_API_URL: BASE,
    BOT_API_SECRET: SECRET,
    ...overrides,
  };
  for (const [key, value] of Object.entries(resolved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
  return import("./bot");
}

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(FIXEMARK));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

afterAll(() => {
  vi.useRealTimers();
  delete process.env.DATABASE_URL;
  delete process.env.BOT_API_URL;
  delete process.env.BOT_API_SECRET;
});

beforeEach(async () => {
  bot = await loadBot();
});

function expectedSignature(message: string): string {
  return createHmac("sha256", SECRET).update(message, "utf8").digest("hex");
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

describe("botApi envelope contract", () => {
  it("signs a GET with the four-part canonical string and no body", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ dashboard: {} }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await bot.botApi("/api/bot/users/123", {
      method: "GET",
      discordId: "123",
    });

    expect(result.ok).toBe(true);
    expect(result.status).toBe(200);
    expect(result.data).toEqual({ dashboard: {} });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${BASE}/api/bot/users/123`);
    expect(init.method).toBe("GET");
    // No body bytes: body-less requests keep the four-part message.
    expect(init.body).toBeNull();
    const headers = init.headers as Record<string, string>;
    expect(headers["accept"]).toBe("application/json");
    expect(headers["x-acw-bot-timestamp"]).toBe(String(NOW_SECONDS));
    expect(headers["x-acw-bot-signature"]).toBe(
      expectedSignature(`${NOW_SECONDS}\nGET\n/api/bot/users/123\n123`),
    );
    expect(headers["content-type"]).toBeUndefined();
  });

  it("binds the SHA-256 of the exact body bytes into a POST signature", async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const body = { provider: "spotify" };

    await bot.botApi("/api/bot/links/spotify/start", {
      method: "POST",
      discordId: "123",
      body,
    });

    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    // The exact bytes on the wire are what the consumer hashes, not the
    // object — JSON.stringify here must stay byte-identical to production.
    const bodyText = init.body as string;
    expect(bodyText).toBe(JSON.stringify(body));
    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-acw-bot-signature"]).toBe(
      expectedSignature(
        [
          String(NOW_SECONDS),
          "POST",
          "/api/bot/links/spotify/start",
          "123",
          sha256Hex(bodyText),
        ].join("\n"),
      ),
    );
  });

  it("returns 503 without calling fetch when the bot API is unconfigured", async () => {
    bot = await loadBot({ BOT_API_URL: undefined });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const result = await bot.botApi("/api/bot/users/123");

    expect(result).toEqual({
      ok: false,
      status: 503,
      error: "The bot API is not configured yet.",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("surfaces the API's error field and keeps non-ok data", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ error: "not linked" }), { status: 404 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await bot.botApi("/api/bot/users/123", { discordId: "123" });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(404);
    expect(result.error).toBe("not linked");
    expect(result.data).toEqual({ error: "not linked" });
  });

  it("falls back to a generic message for non-JSON error bodies", async () => {
    const fetchMock = vi.fn(
      async () => new Response("<html>boom</html>", { status: 502 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const result = await bot.botApi("/api/bot/users/123", { discordId: "123" });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(502);
    expect(result.error).toBe("The bot API returned HTTP 502.");
  });

  it("never throws on network failure — status 0 with a friendly error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(async () => {
      throw new Error("offline");
    });
    vi.stubGlobal("fetch", fetchMock);

    const result = await bot.botApi("/api/bot/users/123", { discordId: "123" });

    expect(result.ok).toBe(false);
    expect(result.status).toBe(0);
    expect(result.error).toBe("Could not reach the bot right now.");
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();
  });

  it("trims trailing slashes from the configured base URL", async () => {
    bot = await loadBot({ BOT_API_URL: `${BASE}/` });
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({}), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await bot.botApi("/api/bot/status");

    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(url).toBe(`${BASE}/api/bot/status`);
  });
});
