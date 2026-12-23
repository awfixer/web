import { GET } from "@solidjs/web/server-functions";

import { requireStepUpAccount } from "../server/account";
import {
  cancelAccountSubscription,
  changeAccountSubscriptionFunding,
  changeAccountSubscriptionPlan,
  checkoutAccountSubscription,
  loadSubscriptionOverview,
  pauseAccountSubscription,
  resumeAccountSubscription,
  retryAccountSubscriptionPayment,
} from "./medusa";
import { inputString, inputText } from "./inputs";
import type {
  AccountSubscriptionOverview,
  SubscriptionActionResult,
  SubscriptionTier,
} from "./account-types";

function parseTier(value: unknown): SubscriptionTier {
  if (value === "base" || value === "pro" || value === "max") return value;
  throw new Error("Choose Base, Pro, or Max.");
}

function parseFunding(value: unknown): "store_credit" | "card" {
  if (value === "store_credit" || value === "card") return value;
  throw new Error("Choose store credit or a card.");
}

function parseSubscriptionId(value: unknown): string {
  const id = inputString(value).trim();
  if (!id) throw new Error("Missing subscription.");
  return id;
}

function optionalPaymentMethodId(value: unknown): string | null {
  const text = inputText(value, 200).trim();
  return text || null;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function actionError(cause: unknown): string {
  if (
    cause instanceof Error &&
    (cause.name === "TimeoutError" ||
      /aborted due to timeout/i.test(cause.message))
  ) {
    return "The request took too long to finish. The page was refreshed to show its current state; check below before trying again.";
  }
  return (
    cause instanceof Error ? cause.message.trim() : String(cause ?? "").trim()
  ) || "The subscription request could not be completed.";
}

/**
 * Run a subscription mutation and return its outcome as data. Throwing across
 * a Solid server-function boundary masks the message as "Internal Server
 * Error" in production; returning the error preserves the actionable Medusa
 * message (insufficient store credit, missing card, ownership errors, etc.).
 */
async function runAction(
  execute: () => Promise<AccountSubscriptionOverview>,
): Promise<SubscriptionActionResult> {
  try {
    return { ok: true, overview: await execute() };
  } catch (cause) {
    return { ok: false, error: actionError(cause) };
  }
}

export const getSubscriptionOverview = GET(
  async (): Promise<AccountSubscriptionOverview> => {
    "use server";
    return loadSubscriptionOverview(await requireStepUpAccount());
  },
);

export async function subscribeToPlan(
  input: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () => {
    const data = record(input);
    return checkoutAccountSubscription(await requireStepUpAccount(), {
      plan: parseTier(data.plan),
      funding: parseFunding(data.funding),
      paymentMethodId: optionalPaymentMethodId(data.paymentMethodId),
    });
  });
}

export async function pauseSubscription(
  subscriptionId: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () =>
    pauseAccountSubscription(
      await requireStepUpAccount(),
      parseSubscriptionId(subscriptionId),
    ),
  );
}

export async function resumeSubscription(
  subscriptionId: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () =>
    resumeAccountSubscription(
      await requireStepUpAccount(),
      parseSubscriptionId(subscriptionId),
    ),
  );
}

export async function cancelSubscription(
  subscriptionId: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () =>
    cancelAccountSubscription(
      await requireStepUpAccount(),
      parseSubscriptionId(subscriptionId),
    ),
  );
}

export async function changeSubscriptionPlan(
  subscriptionId: unknown,
  input: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () => {
    const data = record(input);
    return changeAccountSubscriptionPlan(await requireStepUpAccount(), {
      subscriptionId: parseSubscriptionId(subscriptionId),
      plan: parseTier(data.plan),
      funding: parseFunding(data.funding),
      paymentMethodId: optionalPaymentMethodId(data.paymentMethodId),
    });
  });
}

export async function changeSubscriptionFunding(
  subscriptionId: unknown,
  input: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () => {
    const data = record(input);
    return changeAccountSubscriptionFunding(await requireStepUpAccount(), {
      subscriptionId: parseSubscriptionId(subscriptionId),
      funding: parseFunding(data.funding),
      paymentMethodId: optionalPaymentMethodId(data.paymentMethodId),
    });
  });
}

export async function retrySubscriptionPayment(
  subscriptionId: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  return runAction(async () =>
    retryAccountSubscriptionPayment(
      await requireStepUpAccount(),
      parseSubscriptionId(subscriptionId),
    ),
  );
}
