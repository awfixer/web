import type { MedusaRequest, MedusaResponse } from "@medusajs/framework/http";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import type { StoreAccountRequest } from "../../../../lib/account-utils";
import {
  resolveAccountCustomerIds,
  toIsoString,
  toNumber,
} from "../../../../lib/account-utils";

interface StoreCreditAccountRow {
  id: string;
  currency_code: string;
  customer_id: string | null;
  created_at: unknown;
  updated_at: unknown;
}

interface AccountTransactionRow {
  id: string;
  type: string;
  amount: unknown;
  note: string | null;
  reference: string | null;
  reference_id: string | null;
  created_at: unknown;
}

const TRANSACTIONS_PER_ACCOUNT = 10;

export async function POST(
  req: MedusaRequest<StoreAccountRequest>,
  res: MedusaResponse,
) {
  const { email } = req.validatedBody;
  const customerIds = await resolveAccountCustomerIds(req.scope, email);
  if (!customerIds.length) {
    res.json({ store_credit_accounts: [] });
    return;
  }

  const query = req.scope.resolve(ContainerRegistrationKeys.QUERY);
  const storeCreditService = req.scope.resolve("store_credit");

  const { data: accounts } = await query.graph({
    entity: "store_credit_account",
    fields: [
      "id",
      "currency_code",
      "customer_id",
      "created_at",
      "updated_at",
    ],
    filters: { customer_id: customerIds },
    pagination: { take: 50, order: { created_at: "DESC" } },
  });

  // The accounts (typically ≤ 2 per customer) are read in parallel; the
  // sequential loop used to chain one stats call + one transactions query
  // per account into ~100 round-trips at the cap.
  const storeCreditAccounts = await Promise.all(
    ((accounts as StoreCreditAccountRow[] | undefined) ?? []).map(
      async (account) => {
        const [stats, { data: transactions }] = await Promise.all([
          storeCreditService.retrieveAccountStats({ account_id: account.id }),
          query.graph({
            entity: "account_transaction",
            fields: [
              "id",
              "type",
              "amount",
              "note",
              "reference",
              "reference_id",
              "created_at",
            ],
            filters: { account_id: account.id },
            pagination: {
              take: TRANSACTIONS_PER_ACCOUNT,
              order: { created_at: "DESC" },
            },
          }),
        ]);
        return {
          id: account.id,
          currency_code: account.currency_code,
          balance: toNumber(stats?.balance),
          credits: toNumber(stats?.credits),
          debits: toNumber(stats?.debits),
          created_at: toIsoString(account.created_at),
          updated_at: toIsoString(account.updated_at),
          transactions:
            (transactions as AccountTransactionRow[] | undefined)?.map(
              (transaction) => ({
                id: transaction.id,
                type: transaction.type,
                amount: toNumber(transaction.amount),
                note: transaction.note ?? null,
                reference: transaction.reference ?? null,
                reference_id: transaction.reference_id ?? null,
                created_at: toIsoString(transaction.created_at),
              }),
            ) ?? [],
        };
      },
    ),
  );

  res.json({ store_credit_accounts: storeCreditAccounts });
}
