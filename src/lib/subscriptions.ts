import { GET } from "@solidjs/web/server-functions";

import { requireStepUpAccount, type Account } from "../server/account";
import { syncDiscordRoleConnectionForUser } from "../server/discord-role";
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
  account: Account,
  execute: () => Promise<AccountSubscriptionOverview>,
): Promise<SubscriptionActionResult> {
  try {
    const overview = await execute();
    // Push the new subscription state (or grace period) to Discord right away
    // for users who already authorized Linked Roles. A Discord/Neon failure
    // must never fail the subscription change itself; the reconciliation
    // cron retries stale rows.
    try {
      await syncDiscordRoleConnectionForUser(account.id);
    } catch (cause) {
      console.error("[discord-role] post-subscription sync failed", cause);
    }
    return { ok: true, overview };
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
  const account = await requireStepUpAccount();
  return runAction(account, async () => {
    const data = record(input);
    return checkoutAccountSubscription(account, {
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
  const account = await requireStepUpAccount();
  return runAction(account, async () =>
    pauseAccountSubscription(
      account,
      parseSubscriptionId(subscriptionId),
    ),
  );
}

export async function resumeSubscription(
  subscriptionId: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  const account = await requireStepUpAccount();
  return runAction(account, async () =>
    resumeAccountSubscription(
      account,
      parseSubscriptionId(subscriptionId),
    ),
  );
}

export async function cancelSubscription(
  subscriptionId: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  const account = await requireStepUpAccount();
  return runAction(account, async () =>
    cancelAccountSubscription(
      account,
      parseSubscriptionId(subscriptionId),
    ),
  );
}

export async function changeSubscriptionPlan(
  subscriptionId: unknown,
  input: unknown,
): Promise<SubscriptionActionResult> {
  "use server";
  const account = await requireStepUpAccount();
  return runAction(account, async () => {
    const data = record(input);
    return changeAccountSubscriptionPlan(account, {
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
  const account = await requireStepUpAccount();
  return runAction(account, async () => {
    const data = record(input);
    return changeAccountSubscriptionFunding(account, {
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
  const account = await requireStepUpAccount();
  return runAction(account, async () =>
    retryAccountSubscriptionPayment(
      account,
      parseSubscriptionId(subscriptionId),
    ),
  );
}
