// Contract test for the Worker → Medusa account HMAC envelope's consumer
// side (docs/boundaries.md). The Worker side is pinned by
// `src/server/account-envelope.test.ts` in the storefront repo; this file
// pins `verifyAccountSignature` (exported as the first middleware of
// `storeAccountMiddlewares`) so the canonical string can no longer drift on
// one end alone: `ts\nMETHOD\npath\naccountId\nemail\n<sha256(rawBody)>`,
// 120 s clock skew, raw-body bytes required, and limit/offset field checks.
//
// Signatures here are computed with node:crypto directly — an independent
// implementation, never the production helper or the Worker's.
/// <reference types="jest" />
import { createHash, createHmac } from "node:crypto";

import { MedusaError } from "@medusajs/framework/utils";

import { storeAccountMiddlewares } from "./middlewares";

import type { MedusaRequest } from "@medusajs/framework/http";

const SECRET = "account-envelope-test-secret-0123456789abcdef";
const PATH = "/store/account/orders";

type Middleware = (
  req: MedusaRequest,
  res: unknown,
  next: () => void,
) => void;

const verifyAccountSignature = storeAccountMiddlewares[0]
  .middlewares[0] as Middleware;

interface RequestShape {
  headers?: Record<string, string | undefined>;
  body?: Record<string, unknown>;
  rawBody?: string;
  method?: string;
  path?: string;
}

function sign(
  timestamp: number,
  method: string,
  path: string,
  rawBody: string,
  accountId: string,
  email: string,
): string {
  return createHmac("sha256", SECRET)
    .update(
      [
        String(timestamp),
        method,
        path,
        accountId,
        email,
        createHash("sha256").update(rawBody, "utf8").digest("hex"),
      ].join("\n"),
    )
    .digest("hex");
}

function makeRequest(
  overrides: RequestShape = {},
): { req: MedusaRequest; next: () => void } {
  const body = {
    accountId: "acc_test",
    email: "owner@example.com",
    ...overrides.body,
  };
  const rawBody = overrides.rawBody ?? JSON.stringify(body);
  const method = overrides.method ?? "POST";
  const path = overrides.path ?? PATH;
  const timestamp = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "x-acw-account-timestamp": String(timestamp),
    "x-acw-account-signature": sign(
      timestamp,
      method,
      path,
      rawBody,
      String(body.accountId),
      String(body.email),
    ),
    ...overrides.headers,
  };
  for (const [key, value] of Object.entries(headers)) {
    if (value === undefined) delete headers[key];
  }
  const req = {
    headers,
    body,
    rawBody: Buffer.from(rawBody, "utf8"),
    method,
    path,
  } as unknown as MedusaRequest;
  return { req, next: jest.fn() };
}

function expectUnauthorized(
  run: () => void,
  expectedType: string = MedusaError.Types.UNAUTHORIZED,
): void {
  expect(run).toThrow(MedusaError);
  try {
    run();
  } catch (error) {
    expect((error as MedusaError).type).toBe(expectedType);
  }
}

describe("verifyAccountSignature (medusa consumer of the account envelope)", () => {
  beforeAll(() => {
    process.env.ACCOUNT_API_SECRET = SECRET;
  });
  afterAll(() => {
    delete process.env.ACCOUNT_API_SECRET;
  });

  it("admits a correctly signed request and passes the body through", () => {
    const { req, next } = makeRequest({ body: { limit: 25 } });
    verifyAccountSignature(req, {}, next);
    expect(next).toHaveBeenCalledTimes(1);
    expect(req.validatedBody).toMatchObject({
      accountId: "acc_test",
      email: "owner@example.com",
      limit: 25,
    });
  });

  it("fails closed when the secret is unconfigured", () => {
    delete process.env.ACCOUNT_API_SECRET;
    const { req, next } = makeRequest();
    expectUnauthorized(() => verifyAccountSignature(req, {}, next));
    expect(next).not.toHaveBeenCalled();
    process.env.ACCOUNT_API_SECRET = SECRET;
  });

  it("rejects missing timestamp, signature, identity, or raw-body bytes", () => {
    const missingHeader = makeRequest();
    delete (missingHeader.req.headers as Record<string, string>)[
      "x-acw-account-timestamp"
    ];
    expectUnauthorized(() =>
      verifyAccountSignature(missingHeader.req, {}, missingHeader.next),
    );

    const missingSignature = makeRequest();
    delete (missingSignature.req.headers as Record<string, string>)[
      "x-acw-account-signature"
    ];
    expectUnauthorized(() =>
      verifyAccountSignature(missingSignature.req, {}, missingSignature.next),
    );

    const missingAccountId = makeRequest({ body: { accountId: "" } });
    expectUnauthorized(() =>
      verifyAccountSignature(missingAccountId.req, {}, missingAccountId.next),
    );

    const missingEmail = makeRequest({ body: { email: "not-an-email" } });
    expectUnauthorized(() =>
      verifyAccountSignature(missingEmail.req, {}, missingEmail.next),
    );

    const missingRawBody = makeRequest();
    (missingRawBody.req as unknown as { rawBody: unknown }).rawBody = undefined;
    expectUnauthorized(() =>
      verifyAccountSignature(missingRawBody.req, {}, missingRawBody.next),
    );
  });

  it("rejects a captured envelope replayed past the 120 s skew window", () => {
    const stale = Math.floor(Date.now() / 1000) - 121;
    const rawBody = JSON.stringify({
      accountId: "acc_test",
      email: "owner@example.com",
    });
    const req = {
      headers: {
        "x-acw-account-timestamp": String(stale),
        "x-acw-account-signature": sign(
          stale,
          "POST",
          PATH,
          rawBody,
          "acc_test",
          "owner@example.com",
        ),
      },
      body: { accountId: "acc_test", email: "owner@example.com" },
      rawBody: Buffer.from(rawBody, "utf8"),
      method: "POST",
      path: PATH,
    } as unknown as MedusaRequest;
    expectUnauthorized(() => verifyAccountSignature(req, {}, jest.fn()));
  });

  it("rejects a tampered body inside the skew window", () => {
    // Sign bytes A, deliver bytes B: the envelope binds the exact body.
    const signedBody = JSON.stringify({
      accountId: "acc_test",
      email: "owner@example.com",
      limit: 10,
    });
    const deliveredBody = JSON.stringify({
      accountId: "acc_test",
      email: "owner@example.com",
      limit: 50,
    });
    const timestamp = Math.floor(Date.now() / 1000);
    const req = {
      headers: {
        "x-acw-account-timestamp": String(timestamp),
        "x-acw-account-signature": sign(
          timestamp,
          "POST",
          PATH,
          signedBody,
          "acc_test",
          "owner@example.com",
        ),
      },
      body: JSON.parse(deliveredBody),
      rawBody: Buffer.from(deliveredBody, "utf8"),
      method: "POST",
      path: PATH,
    } as unknown as MedusaRequest;
    expectUnauthorized(() => verifyAccountSignature(req, {}, jest.fn()));
  });

  it("rejects out-of-range limit and offset with invalid_data", () => {
    for (const limit of [0, 51, "25", 2.5]) {
      const { req, next } = makeRequest({ body: { limit } });
      expectUnauthorized(
        () => verifyAccountSignature(req, {}, next),
        MedusaError.Types.INVALID_DATA,
      );
      expect(next).not.toHaveBeenCalled();
    }
    for (const offset of [-1, "10"]) {
      const { req, next } = makeRequest({ body: { offset } });
      expectUnauthorized(
        () => verifyAccountSignature(req, {}, next),
        MedusaError.Types.INVALID_DATA,
      );
      expect(next).not.toHaveBeenCalled();
    }
  });
});
