import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  MedusaNextFunction,
  MedusaRequest,
  MedusaResponse,
} from "@medusajs/framework/http";
import { MedusaError } from "@medusajs/framework/utils";

import type { StoreAccountRequest } from "../../../lib/account-utils";

const MAX_CLOCK_SKEW_SECONDS = 120;

function verifyAccountSignature(
  req: MedusaRequest,
  _res: MedusaResponse,
  next: MedusaNextFunction,
) {
  const secret = process.env.ACCOUNT_API_SECRET;
  const timestamp = req.headers["x-acw-account-timestamp"];
  const signature = req.headers["x-acw-account-signature"];
  const body = (req.body ?? {}) as Record<string, unknown>;
  const accountId = body.accountId;
  const email = body.email;

  if (
    !secret ||
    typeof timestamp !== "string" ||
    typeof signature !== "string" ||
    typeof accountId !== "string" ||
    !accountId ||
    typeof email !== "string" ||
    !email.includes("@") ||
    // preserveRawBody is configured for /store/account/*; without the exact
    // bytes the envelope cannot be verified at all — fail closed.
    !Buffer.isBuffer(req.rawBody)
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Invalid account request.",
    );
  }

  const limit = body.limit;
  if (
    limit !== undefined &&
    (typeof limit !== "number" ||
      !Number.isInteger(limit) ||
      limit < 1 ||
      limit > 50)
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Invalid account request.",
    );
  }
  const offset = body.offset;
  if (
    offset !== undefined &&
    (typeof offset !== "number" ||
      !Number.isInteger(offset) ||
      offset < 0)
  ) {
    throw new MedusaError(
      MedusaError.Types.INVALID_DATA,
      "Invalid account request.",
    );
  }

  const issuedAt = Number(timestamp);
  if (
    !Number.isInteger(issuedAt) ||
    Math.abs(Math.floor(Date.now() / 1000) - issuedAt) >
      MAX_CLOCK_SKEW_SECONDS
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Expired account request.",
    );
  }

  // The envelope binds the timestamp, method, path, identity, and the SHA-256
  // of the exact request bytes — a captured envelope can't be replayed with a
  // different body inside the clock-skew window.
  const expected = createHmac("sha256", secret)
    .update(
      [
        timestamp,
        req.method,
        req.path,
        accountId,
        email,
        createHash("sha256").update(req.rawBody).digest("hex"),
      ].join("\n"),
    )
    .digest("hex");
  const expectedBuffer = Buffer.from(expected, "utf8");
  const providedBuffer = Buffer.from(signature, "utf8");

  if (
    expectedBuffer.length !== providedBuffer.length ||
    !timingSafeEqual(expectedBuffer, providedBuffer)
  ) {
    throw new MedusaError(
      MedusaError.Types.UNAUTHORIZED,
      "Invalid account request.",
    );
  }

  // Preserve arbitrary extra fields for write routes (address/payment payloads).
  req.validatedBody = body as unknown as StoreAccountRequest;
  next();
}

export const storeAccountMiddlewares = [
  {
    method: "POST" as const,
    matcher: "/store/account*",
    // preserveRawBody gives the middleware the exact bytes (req.rawBody) that
    // the Worker signed — without it every request fails closed.
    bodyParser: { preserveRawBody: true },
    middlewares: [verifyAccountSignature],
  },
];
