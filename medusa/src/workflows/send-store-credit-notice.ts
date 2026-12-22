import { MedusaError, Modules } from "@medusajs/framework/utils";
import type { MedusaContainer } from "@medusajs/framework/types";
import {
  createStep,
  createWorkflow,
  StepResponse,
  transform,
  WorkflowResponse,
} from "@medusajs/framework/workflows-sdk";
import { ContainerRegistrationKeys } from "@medusajs/framework/utils";

import { toIsoString, toNumber } from "../lib/account-utils";
import { sendNotificationStep } from "./steps/send-notification";

export interface SendStoreCreditNoticeInput {
  account_id: string;
  transaction_id?: string;
  /** Set for automatic notices; omit for manual sends/resends. */
  idempotency_key?: string;
}

interface StoreCreditAccountRow {
  id: string;
  currency_code: string;
  customer_id: string | null;
}

interface StoreCreditTransactionRow {
  id: string;
  account_id: string;
  amount: unknown;
  type: string;
  note: string | null;
  reference: string | null;
  reference_id: string | null;
  created_at: unknown;
}

interface StoreCreditNoticeData {
  email: string;
  template_data: {
    customer: {
      id: string;
      email: string;
      first_name: string | null;
      last_name: string | null;
    };
    account: {
      id: string;
      currency_code: string;
      balance: number;
    };
    transaction: {
      id: string;
      amount: number;
      type: "credit";
      note: string | null;
      reference: string | null;
      reference_id: string | null;
      created_at: string | null;
    };
    account_url: string;
  };
  idempotency_key: string | null;
}

function storefrontAccountUrl(): string {
  const origin = (process.env.STOREFRONT_URL || "https://acw.rest").replace(
    /\/+$/,
    "",
  );
  return `${origin}/account`;
}

const loadStoreCreditNoticeDataStep = createStep(
  "load-store-credit-notice-data",
  async (
    input: SendStoreCreditNoticeInput,
    { container }: { container: MedusaContainer },
  ) => {
    const query = container.resolve(ContainerRegistrationKeys.QUERY);

    const { data: accounts } = await query.graph({
      entity: "store_credit_account",
      fields: ["id", "currency_code", "customer_id"],
      filters: { id: input.account_id },
    });
    const account = (accounts as StoreCreditAccountRow[] | undefined)?.[0];
    if (!account) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        "Store credit account not found.",
      );
    }
    if (!account.customer_id) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This store credit account has no customer to notify.",
      );
    }

    const customerService = container.resolve(Modules.CUSTOMER);
    const customer = await customerService.retrieveCustomer(
      account.customer_id,
    );
    if (!customer?.email) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "This customer has no email address to notify.",
      );
    }

    const { data: transactions } = await query.graph({
      entity: "account_transaction",
      fields: [
        "id",
        "account_id",
        "amount",
        "type",
        "note",
        "reference",
        "reference_id",
        "created_at",
      ],
      filters: {
        account_id: account.id,
        type: "credit",
        ...(input.transaction_id ? { id: input.transaction_id } : {}),
      },
      pagination: { take: 1, order: { created_at: "DESC" } },
    });
    const transaction = (
      transactions as StoreCreditTransactionRow[] | undefined
    )?.[0];
    if (!transaction) {
      throw new MedusaError(
        MedusaError.Types.NOT_FOUND,
        input.transaction_id
          ? "That credit transaction was not found on this store credit account."
          : "No credit transaction found on this store credit account.",
      );
    }

    const storeCreditService = container.resolve("store_credit");
    const stats = await storeCreditService.retrieveAccountStats({
      account_id: account.id,
    });

    return new StepResponse<StoreCreditNoticeData>({
      email: customer.email,
      template_data: {
        customer: {
          id: customer.id,
          email: customer.email,
          first_name: customer.first_name ?? null,
          last_name: customer.last_name ?? null,
        },
        account: {
          id: account.id,
          currency_code: account.currency_code,
          balance: toNumber(stats?.balance),
        },
        transaction: {
          id: transaction.id,
          amount: toNumber(transaction.amount),
          type: "credit",
          note: transaction.note ?? null,
          reference: transaction.reference ?? null,
          reference_id: transaction.reference_id ?? null,
          created_at: toIsoString(transaction.created_at),
        },
        account_url: storefrontAccountUrl(),
      },
      idempotency_key: input.idempotency_key ?? null,
    });
  },
);

export const sendStoreCreditNoticeWorkflow = createWorkflow(
  "send-store-credit-notice",
  (input: SendStoreCreditNoticeInput) => {
    const notice = loadStoreCreditNoticeDataStep(input);

    const notifications = transform({ notice }, ({ notice }) => [
      {
        to: notice.email,
        channel: "email",
        template: "store-credit-notice",
        data: notice.template_data,
        trigger_type: "store-credit-notice",
        resource_type: "store_credit_account_transaction",
        resource_id: notice.template_data.transaction.id,
        receiver_id: notice.template_data.customer.id,
        ...(notice.idempotency_key
          ? { idempotency_key: notice.idempotency_key }
          : {}),
      },
    ]);

    const sent = sendNotificationStep(notifications);

    return new WorkflowResponse({ notice, notification: sent });
  },
);
