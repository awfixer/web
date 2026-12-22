import { createHmac, timingSafeEqual } from "node:crypto";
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
    !email.includes("@")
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

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}\n${req.path}\n${accountId}\n${email}`)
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
    middlewares: [verifyAccountSignature],
  },
];
