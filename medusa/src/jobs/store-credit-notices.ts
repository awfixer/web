import { ContainerRegistrationKeys, Modules } from "@medusajs/framework/utils";
import type { MedusaContainer } from "@medusajs/framework/types";
import * as Sentry from "@sentry/node";

import { sendStoreCreditNoticeWorkflow } from "../workflows/send-store-credit-notice";

const NOTICE_WINDOW = 200;

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (
    error &&
    typeof error === "object" &&
    "message" in error &&
    typeof (error as { message?: unknown }).message === "string"
  ) {
    return (error as { message: string }).message;
  }
  return String(error);
}

interface CreditTransactionRow {
  id: string;
  account_id: string;
}

interface StoreCreditAccountRow {
  id: string;
  customer_id: string | null;
}

interface CustomerRow {
  id: string;
  email: string | null;
}

interface NotificationRow {
  resource_id?: string | null;
  status?: string | null;
}

/**
 * Sends the automatic store credit notice for every credit transaction that
 * has not been successfully notified yet. The notification module's
 * idempotency key (`store-credit-notice/<transaction_id>`) makes reruns safe
 * across the two Fly regions and retries failed sends.
 */
export default async function storeCreditNoticesJob(
  container: MedusaContainer,
) {
  const query = container.resolve(ContainerRegistrationKeys.QUERY);
  const notificationService = container.resolve(Modules.NOTIFICATION);
  const logger = container.resolve(ContainerRegistrationKeys.LOGGER);

  const { data: transactions } = await query.graph({
    entity: "account_transaction",
    fields: ["id", "account_id"],
    filters: { type: "credit" },
    pagination: { take: NOTICE_WINDOW, order: { created_at: "DESC" } },
  });
  const credits = transactions as CreditTransactionRow[] | undefined;
  if (!credits?.length) return;

  const accountIds = [...new Set(credits.map((credit) => credit.account_id))];
  const { data: accounts } = await query.graph({
    entity: "store_credit_account",
    fields: ["id", "customer_id"],
    filters: { id: accountIds },
    pagination: { take: accountIds.length },
  });
  const accountById = new Map(
    ((accounts as StoreCreditAccountRow[] | undefined) ?? []).map((account) => [
      account.id,
      account,
    ]),
  );
  const customerIds = [
    ...new Set(
      [...accountById.values()]
        .map((account) => account.customer_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];
  if (!customerIds.length) return;

  const customerService = container.resolve(Modules.CUSTOMER);
  const customers = (await customerService.listCustomers({
    id: customerIds,
  })) as CustomerRow[];
  const customerById = new Map(customers.map((customer) => [customer.id, customer]));

  const candidates = credits
    .map((credit) => {
      const account = accountById.get(credit.account_id);
      const customer = account?.customer_id
        ? customerById.get(account.customer_id)
        : undefined;
      if (!account?.customer_id || !customer?.email) return null;
      return {
        transaction_id: credit.id,
        account_id: credit.account_id,
        idempotency_key: `store-credit-notice/${credit.id}`,
      };
    })
    .filter((candidate): candidate is NonNullable<typeof candidate> =>
      Boolean(candidate),
    );
  if (!candidates.length) return;

  // Read every matching notification, not just one take: manual resends add
  // extra rows with the same template/resource, and an unordered capped list
  // could omit another transaction's success row and re-send it.
  const sentTransactionIds = new Set<string>();
  for (let skip = 0; ; skip += 100) {
    const page = (await notificationService.listNotifications(
      {
        resource_id: candidates.map((candidate) => candidate.transaction_id),
        template: "store-credit-notice",
      },
      { take: 100, skip },
    )) as NotificationRow[] | undefined;
    for (const notification of page ?? []) {
      if (notification.status === "success" && notification.resource_id) {
        sentTransactionIds.add(notification.resource_id);
      }
    }
    if (!page || page.length < 100) break;
  }

  for (const candidate of candidates) {
    if (sentTransactionIds.has(candidate.transaction_id)) continue;
    try {
      await sendStoreCreditNoticeWorkflow(container).run({
        input: {
          account_id: candidate.account_id,
          transaction_id: candidate.transaction_id,
          idempotency_key: candidate.idempotency_key,
        },
      });
    } catch (error) {
      logger.error(
        `store-credit-notices: failed for transaction ${candidate.transaction_id}: ${errorMessage(error)}`,
      );
      Sentry.captureException(error, {
        tags: { area: "medusa-job", operation: "store-credit-notices" },
        extra: { transaction_id: candidate.transaction_id },
      });
    }
  }
}

export const config = {
  name: "store-credit-notices",
  schedule: "* * * * *",
};
