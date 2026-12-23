// Seam test for the Better Auth ↔ Medusa identity-federation boundary
// (docs/boundaries.md). `provisionCustomerSdk` derives a customer's
// emailpass credentials from the account id and MEDUSA_CUSTOMER_SECRET,
// logs in (registering on first use), and shares one in-flight provisioning
// promise per account so concurrent dashboard/cart calls cannot race a new
// account into two auth/customer creations.
//
// The SDK is mocked at its import seam; the credentials are verified against
// an independent node:crypto derivation (never the production helper). The
// derived password is load-bearing: changing the derivation would orphan
// every existing customer's saved credentials, which is why it is pinned.
import { createHmac } from "node:crypto";

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => {
  class MockFetchError extends Error {
    status?: number;
    constructor(status: number) {
      super(`HTTP ${status}`);
      this.status = status;
    }
  }
  return {
    MockFetchError,
    buildSdk: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
    retrieve: vi.fn(),
    create: vi.fn(),
  };
});

vi.mock("@medusajs/js-sdk", () => ({
  // `createSdk` news the SDK up; a class whose constructor returns the
  // per-scenario mock object keeps that call shape intact.
  default: class MockMedusa {
    constructor() {
      return mocks.buildSdk();
    }
  },
  FetchError: mocks.MockFetchError,
}));

function makeSdk() {
  return {
    auth: { login: mocks.login, register: mocks.register },
    store: {
      customer: { retrieve: mocks.retrieve, create: mocks.create },
    },
    client: { fetch_: vi.fn() },
  };
}

function existingCustomerSdk() {
  const sdk = makeSdk();
  mocks.buildSdk.mockImplementation(() => sdk);
  mocks.login.mockResolvedValue("token");
  mocks.retrieve.mockResolvedValue({ customer: { id: "cus_existing" } });
  return sdk;
}

function freshCustomerSdk(customerId = "cus_new") {
  const sdk = makeSdk();
  mocks.buildSdk.mockImplementation(() => sdk);
  mocks.login
    .mockRejectedValueOnce(new mocks.MockFetchError(401))
    .mockResolvedValue("token");
  mocks.register.mockResolvedValue(undefined);
  mocks.create.mockResolvedValue({ customer: { id: customerId } });
  return sdk;
}

function independentDerivedPassword(
  accountId: string,
  secret: string,
): string {
  // Independent implementation of the derivation contract in
  // provisionCustomerSdkUncached: HMAC-SHA256 over `medusa-customer:v1:<id>`,
  // hex → bytes → URL-safe base64, `acw-` prefixed.
  const hex = createHmac("sha256", secret)
    .update(`medusa-customer:v1:${accountId}`)
    .digest("hex");
  const bytes = Buffer.from(hex, "hex");
  const encoded = bytes
    .toString("base64")
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  return `acw-${encoded}`;
}

interface Account {
  id: string;
  email: string;
  name: string;
  emailVerified: boolean;
  mfaVerified: boolean;
  stepUpAt: string | null;
  stepUpFresh: boolean;
  role: string;
  isAdmin: boolean;
  passkeys: Array<never>;
  createdAt: string;
}

const account: Account = {
  id: "user_seam",
  email: "seam@example.com",
  name: "Seam Tester",
  emailVerified: true,
  mfaVerified: true,
  stepUpAt: null,
  stepUpFresh: false,
  role: "user",
  isAdmin: false,
  passkeys: [],
  createdAt: new Date(0).toISOString(),
};

const SECRET = "medusa-customer-secret-for-tests-0123456789";

// One import for the whole suite: medusa.ts's graph is heavy and
// re-importing it per test times out under parallel workers. Every scenario
// fully awaits its provisioning (success or swallowed-error view), so the
// module's in-flight map is always empty between tests.
let mod: typeof import("../lib/medusa");

beforeAll(async () => {
  mod = await import("../lib/medusa");
}, 30_000);

let savedEnv: Record<string, string | undefined>;

const ENV_KEYS = [
  "MEDUSA_BACKEND_URL",
  "MEDUSA_PUBLISHABLE_KEY",
  "MEDUSA_CUSTOMER_SECRET",
  "ACCOUNT_API_SECRET",
] as const;

beforeEach(() => {
  savedEnv = Object.fromEntries(
    ENV_KEYS.map((key) => [key, process.env[key]]),
  );
  process.env.MEDUSA_BACKEND_URL = "https://medusa.test";
  process.env.MEDUSA_PUBLISHABLE_KEY = "pk_test";
  process.env.MEDUSA_CUSTOMER_SECRET = SECRET;
  process.env.ACCOUNT_API_SECRET = SECRET.padEnd(32, "x");
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({ addresses: [] }, { status: 200 }),
    ),
  );
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  vi.restoreAllMocks();
});

describe("provisionCustomerSdk identity seam", () => {
  it("derives stable, independently reproducible credentials", async () => {
    existingCustomerSdk();

    await mod.loadAccountAddresses(account);
    const firstLogin = mocks.login.mock.calls[0]?.[2] as
      | { email: string; password: string }
      | undefined;
    const firstPassword = firstLogin?.password;
    expect(firstPassword).toBe(independentDerivedPassword(account.id, SECRET));

    // A second provisioning round for the same account must present the
    // exact same credentials to Medusa (otherwise existing customers break).
    mocks.login.mockClear();
    mocks.retrieve.mockClear();
    await mod.loadAccountAddresses(account);
    const secondLogin = mocks.login.mock.calls[0]?.[2] as
      | { email: string; password: string }
      | undefined;
    expect(secondLogin?.password).toBe(firstPassword);
    expect(secondLogin?.email).toBe(account.email);
  });

  it("derives distinct credentials per account id", async () => {
    existingCustomerSdk();

    await mod.loadAccountAddresses(account);
    const other = { ...account, id: "user_other" };
    await mod.loadAccountAddresses(other);
    const passwords = mocks.login.mock.calls.map(
      (call) => (call[2] as { password: string }).password,
    );
    expect(passwords[0]).not.toBe(passwords[1]);
    expect(passwords[1]).toBe(independentDerivedPassword(other.id, SECRET));
  });

  it("shares one in-flight provisioning pass for concurrent callers", async () => {
    existingCustomerSdk();

    const [first, second] = await Promise.all([
      mod.loadAccountAddresses(account),
      mod.loadAccountAddresses(account),
    ]);

    // One provisioning pass = one login for an existing customer. Two
    // passes would mean the concurrent calls raced (the exact failure this
    // seam guards against on a brand-new account).
    expect(mocks.login).toHaveBeenCalledTimes(1);
    expect(first).toEqual({ configured: true, addresses: [] });
    expect(second).toEqual({ configured: true, addresses: [] });
  });

  it("re-provisions after the in-flight promise settles", async () => {
    existingCustomerSdk();

    await mod.loadAccountAddresses(account);
    mocks.login.mockClear();
    await mod.loadAccountAddresses(account);
    expect(mocks.login).toHaveBeenCalledTimes(1);
  });

  it("registers on first use and creates the customer record", async () => {
    freshCustomerSdk("cus_fresh");

    const view = await mod.loadAccountAddresses(account);

    expect(mocks.register).toHaveBeenCalledTimes(1);
    expect(mocks.register).toHaveBeenCalledWith(
      "customer",
      "emailpass",
      expect.objectContaining({ email: account.email }),
    );
    expect(mocks.create).toHaveBeenCalledWith(
      expect.objectContaining({ email: account.email }),
    );
    // The post-register login presents the same derived credentials.
    const postRegisterLogin = mocks.login.mock.calls.at(-1)?.[2] as {
      password: string;
    };
    expect(postRegisterLogin.password).toBe(
      independentDerivedPassword(account.id, SECRET),
    );
    expect(view).toEqual({ configured: true, addresses: [] });
  });
});
