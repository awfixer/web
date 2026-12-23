// Contract test for the Resend → Worker inbound boundary's signature half
// (docs/boundaries.md standing gap, now closed). Resend signs webhook
// deliveries with Svix-style headers (the `resend` package verifies through
// `standardwebhooks`), and `handleResendWebhook` must reject anything the
// signature does not vouch for — including a valid signature replayed over a
// different body and a captured envelope replayed past the freshness window.
//
// The signer below is an independent node:crypto implementation of the
// standardwebhooks scheme (never the production verifier): strip the
// `whsec_` prefix, base64-decode the secret, HMAC-SHA256 over
// `<id>.<timestamp>.<payload>`, and emit `v1,<base64>`. The ±5 minute
// freshness window is part of the contract and is asserted stale-side.
import { createHmac, randomBytes } from "node:crypto";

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

const SECRET = `whsec_${randomBytes(32).toString("base64")}`;
const MSG_ID = "msg_test_0001";

function svixSignature(
  secret: string,
  msgId: string,
  timestampSeconds: number,
  payload: string,
): string {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const toSign = `${msgId}.${timestampSeconds}.${payload}`;
  return `v1,${createHmac("sha256", key).update(toSign, "utf8").digest("base64")}`;
}

function signedRequest(
  payload: string,
  options: {
    secret?: string;
    timestampSeconds?: number;
    drop?: "svix-id" | "svix-timestamp" | "svix-signature";
  } = {},
): Request {
  const timestamp = options.timestampSeconds ?? Math.floor(Date.now() / 1000);
  const headers = new Headers({
    "content-type": "application/json",
    "svix-id": MSG_ID,
    "svix-timestamp": String(timestamp),
    "svix-signature": svixSignature(
      options.secret ?? SECRET,
      MSG_ID,
      timestamp,
      payload,
    ),
  });
  if (options.drop) headers.delete(options.drop);
  return new Request("https://acw.rest/api/webhooks/resend", {
    method: "POST",
    headers,
    body: payload,
  });
}

// The handler captures its Resend client (and the webhook secret) at module
// load, so scenarios with different env need their own module copy. The
// configured-env cases share one import (done in beforeAll — the graph is
// heavy and re-importing it per test times out under parallel workers); the
// two fail-closed cases import inside the test after deleting the env var,
// with an explicit generous timeout for the same reason.
//
// beforeAll must set the env BEFORE the import: CI has no .env file and no
// exported secrets, so a module imported ahead of the env would capture
// receivingResend === null and answer 503 to every configured-path test.
let handler: typeof import("./support-inbound")["handleResendWebhook"];

async function importFresh(): Promise<
  typeof import("./support-inbound")
> {
  vi.resetModules();
  return await import("./support-inbound");
}

const ENV_KEYS = [
  "RESEND_WEBHOOK_SECRET",
  "RESEND_RECEIVING_API_KEY",
  "DATABASE_URL",
] as const;

let savedEnv: Record<string, string | undefined>;

beforeAll(async () => {
  savedEnv = Object.fromEntries(
    ENV_KEYS.map((key) => [key, process.env[key]]),
  );
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  process.env.RESEND_RECEIVING_API_KEY = "re_test_key";
  // support-inbound's import graph builds a (lazy) Neon client; give it a
  // syntactically valid URL. No query runs — these cases stop at the
  // signature boundary.
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
  ({ handleResendWebhook: handler } = await importFresh());
}, 30_000);

afterAll(() => {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

beforeEach(() => {
  process.env.RESEND_WEBHOOK_SECRET = SECRET;
  process.env.RESEND_RECEIVING_API_KEY = "re_test_key";
  process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => {
      throw new Error("webhook tests must not reach the network");
    }),
  );
});

afterEach(() => {
  // Restores the pre-suite env (unset in CI), so the next beforeEach starts
  // clean even after a test deleted a key.
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("handleResendWebhook signature boundary", () => {
  it("returns 503 fail-closed when the webhook secret is unconfigured", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const { handleResendWebhook: freshHandler } = await importFresh();
    const response = await freshHandler(
      signedRequest(JSON.stringify({ type: "email.received", data: {} })),
    );
    expect(response.status).toBe(503);
  }, 20_000);

  it("returns 503 fail-closed when the receiving key is unconfigured", async () => {
    delete process.env.RESEND_RECEIVING_API_KEY;
    const { handleResendWebhook: freshHandler } = await importFresh();
    const response = await freshHandler(
      signedRequest(JSON.stringify({ type: "email.received", data: {} })),
    );
    expect(response.status).toBe(503);
  }, 20_000);

  it("returns 400 when a signature header is missing", async () => {
    const payload = JSON.stringify({ type: "email.received", data: {} });
    for (const drop of ["svix-id", "svix-timestamp", "svix-signature"] as const) {
      const response = await handler(signedRequest(payload, { drop }));
      expect(response.status, `missing ${drop}`).toBe(400);
      expect(await response.json()).toEqual({
        error: "Missing webhook signature headers.",
      });
    }
  });

  it("returns 401 when the body does not match the signature", async () => {
    // Sign bytes A, put bytes B on the wire: the signature over the
    // original payload must not vouch for the swapped body.
    const signed = JSON.stringify({
      type: "email.received",
      data: { email_id: "x" },
    });
    const tampered = JSON.stringify({
      type: "email.received",
      data: { email_id: "evil" },
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const response = await handler(
      new Request("https://acw.rest/api/webhooks/resend", {
        method: "POST",
        headers: new Headers({
          "svix-id": MSG_ID,
          "svix-timestamp": String(timestamp),
          "svix-signature": svixSignature(SECRET, MSG_ID, timestamp, signed),
        }),
        body: tampered,
      }),
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "Invalid webhook signature." });
  });

  it("returns 401 when the signature was made with a different secret", async () => {
    const response = await handler(
      signedRequest(JSON.stringify({ type: "email.received", data: {} }), {
        secret: `whsec_${randomBytes(32).toString("base64")}`,
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns 401 when the envelope is replayed past the freshness window", async () => {
    // standardwebhooks tolerates ±5 minutes; six minutes stale must fail.
    const stale = Math.floor(Date.now() / 1000) - 6 * 60;
    const response = await handler(
      signedRequest(JSON.stringify({ type: "email.received", data: {} }), {
        timestampSeconds: stale,
      }),
    );
    expect(response.status).toBe(401);
  });

  it("returns 200 ignored for a validly signed non-received event", async () => {
    const response = await handler(
      signedRequest(JSON.stringify({ type: "email.sent", data: {} })),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, ignored: true });
  });
});
