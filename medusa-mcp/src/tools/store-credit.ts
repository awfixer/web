import { z } from "zod";
import {
  CREATE,
  defined,
  DESTRUCTIVE,
  limitSchema,
  offsetSchema,
  RO,
  type ToolContext,
} from "./helpers.js";

const accountId = z.string().min(1).describe("Store credit account ID (sc_acc_…)");
const amount = z.number().positive().describe("Major units, e.g. 25 or 25.50");

export function registerStoreCreditTools(ctx: ToolContext) {
  const { tool, medusa, confirm, requireSafeId } = ctx;

  tool(
    "list_store_credit_accounts",
    {
      title: "List store credit accounts",
      description:
        "List store credit accounts with customer, currency, balance, credits and debits. Filter by customer or currency.",
      inputSchema: {
        q: z.string().optional(),
        customer_id: z.string().optional(),
        currency_code: z.string().length(3).optional(),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) =>
      medusa.get(
        "/admin/store-credit-accounts",
        defined({
          q: args.q,
          customer_id: args.customer_id,
          currency_code: args.currency_code?.toLowerCase(),
          limit: args.limit,
          offset: args.offset,
        }),
      ),
  );

  tool(
    "get_store_credit_account",
    {
      title: "Get store credit account",
      description: "Get one store credit account with its balance and customer.",
      inputSchema: { account_id: accountId },
      annotations: RO,
    },
    async (args) =>
      medusa.get(
        `/admin/store-credit-accounts/${requireSafeId(args.account_id, "account_id")}`,
      ),
  );

  tool(
    "list_store_credit_transactions",
    {
      title: "List store credit transactions",
      description: "List the credit/debit ledger for a store credit account, newest first.",
      inputSchema: {
        account_id: accountId,
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) =>
      medusa.get(
        `/admin/store-credit-accounts/${requireSafeId(args.account_id, "account_id")}/transactions`,
        { limit: args.limit, offset: args.offset, order: "-created_at" },
      ),
  );

  if (ctx.cfg.readOnly) return;

  tool(
    "save_store_credit_account",
    {
      title: "Create store credit account",
      description:
        "Create a store credit account for a customer and currency. A customer can have one account per currency.",
      inputSchema: {
        currency_code: z.string().length(3).describe("ISO currency, e.g. usd"),
        customer_id: z.string().optional(),
        metadata: z.record(z.string(), z.any()).nullable().optional(),
      },
      annotations: CREATE,
    },
    async (args) =>
      medusa.post(
        "/admin/store-credit-accounts",
        defined({
          currency_code: args.currency_code.toLowerCase(),
          customer_id: args.customer_id,
          metadata: args.metadata,
        }),
      ),
  );

  tool(
    "credit_store_credit_account",
    {
      title: "Credit store credit account",
      description: "Add store credit to an account. Amounts are in major units.",
      inputSchema: {
        account_id: accountId,
        amount,
        note: z.string().optional(),
      },
      annotations: CREATE,
    },
    async (args) => {
      const id = requireSafeId(args.account_id, "account_id");
      return medusa.post(`/admin/store-credit-accounts/${id}/credit`, {
        amount: args.amount,
        ...(args.note ? { note: args.note } : {}),
      });
    },
  );

  tool(
    "debit_store_credit_account",
    {
      title: "Debit store credit account",
      description:
        "Remove store credit from an account (refund correction, manual charge). Confirm before using.",
      inputSchema: {
        account_id: accountId,
        amount,
        note: z.string().optional(),
      },
      annotations: DESTRUCTIVE,
    },
    async (args, extra) => {
      const id = requireSafeId(args.account_id, "account_id");
      await confirm(
        extra,
        `Debit ${args.amount} from store credit account ${id}${args.note ? ` (${args.note})` : ""}?`,
      );
      return medusa.post(`/admin/store-credit-accounts/${id}/debit`, {
        amount: args.amount,
        ...(args.note ? { note: args.note } : {}),
      });
    },
  );
}
