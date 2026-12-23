/**
 * Contract test for the signed Worker → Medusa account envelope
 * (src/lib/medusa.ts `requestAccountResource`, exercised through the public
 * `loadAccountStoreCredit`). The consumer is
 * medusa/src/api/store/account/middlewares.ts: the canonical string
 * `timestamp\nmethod\npath\naccountId\nemail\n<sha256(exact body bytes)>` is
 * the shared contract, and the Worker and Medusa sides must change together —
 * a mismatch fails every account read and write.
 *
 * The expected signature is computed with an INDEPENDENT node:crypto
 * implementation — never the production helper — so a drift in the signing
 * code fails loudly instead of matching itself.
 */
import { createHash, createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { Account } from "./account";

const SECRET = "test-account-secret-0123456789abcdef01234567";
const BASE = "https://medusa.example.test";
const KEY = "pk_test_acw";
const NOW_SECONDS = 1_750_000_000;
const FIXEMARK = "2025-06-15T15:06:40.000Z";
const PATH = "/store/account/store-credit";

type MedusaModule = typeof import("../lib/medusa");

const account: Account = {
  id: "user_1",
  name: "Test Account",
  email: "USER@example.com",
  emailVerified: true,
  mfaVerified: true,
  stepUpAt: null,
  stepUpFresh: false,
  role: "user",
  isAdmin: false,
  passkeys: [],
  createdAt: "2025-01-01T00:00:00.000Z",
};

let medusa: MedusaModule;

/** Sets env (deleting keys passed as undefined), resets modules, imports fresh. */
async function loadMedusa(
  overrides: Record<string, string | undefined> = {},
) {
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
  const resolved: Record<string, string | undefined> = {
    MEDUSA_BACKEND_URL: BASE,
    MEDUSA_PUBLISHABLE_KEY: KEY,
    ACCOUNT_API_SECRET: SECRET,
    ...overrides,
  };
  for (const [key, value] of Object.entries(resolved)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.resetModules();
  return import("../lib/medusa");
}

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(FIXEMARK));
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.CF_ACCESS_CLIENT_ID;
  delete process.env.CF_ACCESS_CLIENT_SECRET;
});

afterAll(() => {
  vi.useRealTimers();
  delete process.env.DATABASE_URL;
  delete process.env.MEDUSA_BACKEND_URL;
  delete process.env.MEDUSA_PUBLISHABLE_KEY;
  delete process.env.ACCOUNT_API_SECRET;
  delete process.env.CF_ACCESS_CLIENT_ID;
  delete process.env.CF_ACCESS_CLIENT_SECRET;
});

beforeEach(async () => {
  medusa = await loadMedusa();
});

describe("signed account envelope contract", () => {
  it("sends the exact canonical body and signature the Medusa middleware verifies", async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            store_credit_accounts: [
              {
                currency_code: "usd",
                balance: 12.5,
                credits: 20,
                debits: 7.5,
                transactions: [],
              },
            ],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const view = await medusa.loadAccountStoreCredit(account);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${BASE}${PATH}`);
    expect(init.method).toBe("POST");

    // The body must be byte-identical to what the Medusa side hashes
    // (req.rawBody via preserveRawBody): identity fields first, then payload.
    const bodyText = init.body as string;
    expect(bodyText).toBe(
      JSON.stringify({ accountId: account.id, email: account.email }),
    );

    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/json");
    expect(headers["x-publishable-api-key"]).toBe(KEY);
    expect(headers["x-acw-account-timestamp"]).toBe(String(NOW_SECONDS));
    expect(headers["x-acw-account-signature"]).toBe(
      createHmac("sha256", SECRET)
        .update(
          [
            String(NOW_SECONDS),
            "POST",
            PATH,
            account.id,
            account.email,
            createHash("sha256").update(bodyText).digest("hex"),
          ].join("\n"),
        )
        .digest("hex"),
    );

    expect(view.configured).toBe(true);
    expect(view.accounts).toHaveLength(1);
    expect(view.accounts[0].balance).toBe(12.5);
    expect(view.accounts[0].currencyCode).toBe("usd");
  });

  it("sends Cloudflare Access service-token headers when configured", async () => {
    process.env.CF_ACCESS_CLIENT_ID = "access-id";
    process.env.CF_ACCESS_CLIENT_SECRET = "access-secret";
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ store_credit_accounts: [] }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await medusa.loadAccountStoreCredit(account);

    const [, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    const headers = init.headers as Record<string, string>;
    expect(headers["CF-Access-Client-Id"]).toBe("access-id");
    expect(headers["CF-Access-Client-Secret"]).toBe("access-secret");
  });

  it("returns configured:false without calling fetch when Medusa is unconfigured", async () => {
    medusa = await loadMedusa({
      MEDUSA_BACKEND_URL: undefined,
      MEDUSA_PUBLISHABLE_KEY: undefined,
    });
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const view = await medusa.loadAccountStoreCredit(account);

    expect(view).toEqual({ configured: false, accounts: [] });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps the backend's error message into the thrown error, generic view error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ message: "Invalid account request." }), {
          status: 401,
        }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const view = await medusa.loadAccountStoreCredit(account);

    expect(view.configured).toBe(true);
    expect(view.accounts).toEqual([]);
    // The view carries the user-facing message; the specific backend message
    // is preserved on the mapped error (logged here, shown by callers that
    // surface requestAccountResource errors directly).
    expect(view.error).toBe("Your store credit could not be loaded right now.");
    const logged = errorSpy.mock.calls.at(-1)?.[1] as Error;
    expect(logged.message).toBe("Invalid account request.");
    errorSpy.mockRestore();
  });
});
