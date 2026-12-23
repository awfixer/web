import { randomUUID } from "node:crypto";
import type {
  AuthorizePaymentInput,
  AuthorizePaymentOutput,
  CancelPaymentInput,
  CancelPaymentOutput,
  CapturePaymentInput,
  CapturePaymentOutput,
  CreateAccountHolderInput,
  CreateAccountHolderOutput,
  DeleteAccountHolderInput,
  DeleteAccountHolderOutput,
  DeletePaymentInput,
  DeletePaymentOutput,
  GetPaymentStatusInput,
  GetPaymentStatusOutput,
  InitiatePaymentInput,
  InitiatePaymentOutput,
  ListPaymentMethodsInput,
  ListPaymentMethodsOutput,
  MedusaContainer,
  PaymentProviderContext,
  ProviderWebhookPayload,
  RefundPaymentInput,
  RefundPaymentOutput,
  RetrievePaymentInput,
  RetrievePaymentOutput,
  UpdatePaymentInput,
  UpdatePaymentOutput,
  UpdateAccountHolderInput,
  UpdateAccountHolderOutput,
  WebhookActionResult,
} from "@medusajs/framework/types";
import {
  AbstractPaymentProvider,
  ContainerRegistrationKeys,
  MathBN,
  MedusaError,
  Modules,
} from "@medusajs/framework/utils";

import {
  STORE_CREDIT_PAYMENT_REFERENCE,
  STORE_CREDIT_REFUND_REFERENCE,
} from "../../lib/store-credit-payment-runtime";

type StoreCreditAccountRecord = {
  id: string;
  customer_id?: string | null;
  currency_code: string;
  created_at?: string | Date | null;
};

type AccountTransactionRecord = {
  id: string;
  account_id?: string;
  type?: string;
  amount?: unknown;
  reference?: string | null;
  reference_id?: string | null;
};

type AccountStats = {
  id?: string;
  balance: unknown;
};

type StoreCreditServiceLike = {
  listStoreCreditAccounts(
    filters: Record<string, unknown>,
  ): Promise<StoreCreditAccountRecord[]>;
  retrieveAccountStats(input: {
    account_id: string;
  }): Promise<AccountStats>;
  debitAccounts(
    input: Array<{
      account_id: string;
      amount: unknown;
      reference: string;
      reference_id: string;
      note?: string;
    }>,
  ): Promise<AccountTransactionRecord[]>;
  creditAccounts(
    input: Array<{
      account_id: string;
      amount: unknown;
      reference: string;
      reference_id: string;
      note?: string;
    }>,
  ): Promise<AccountTransactionRecord[]>;
};

type LockingServiceLike = {
  acquire(
    keys: string | string[],
    options?: { expire?: number; ownerId?: string },
  ): Promise<void>;
  release(keys: string | string[], options?: { ownerId?: string }): Promise<unknown>;
};

type QueryLike = {
  graph(input: {
    entity: string;
    fields: string[];
    filters?: Record<string, unknown>;
    pagination?: { take?: number };
  }): Promise<{ data: unknown[] }>;
};

type StoreCreditSessionData = {
  id?: string;
  account_id?: string;
  customer_id?: string;
  currency_code?: string;
  payment_method?: string | { id?: string } | null;
  charge_key?: string;
  transaction_id?: string;
  refunded_amount?: number;
  amount?: number;
  note?: string;
  status?: string;
};

const PAYMENT_NOTE = "Subscription payment";
const RENEWAL_NOTE = "Subscription renewal";
const REFUND_NOTE = "Subscription refund";

function readString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function readAmount(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (value && typeof value === "object") {
    const record = value as { numeric?: unknown; value?: unknown };
    if (typeof record.numeric === "number") return record.numeric;
    if (typeof record.value === "number") return record.value;
    if (typeof record.value === "string") {
      const parsed = Number.parseFloat(record.value);
      return Number.isFinite(parsed) ? parsed : 0;
    }
  }
  return 0;
}

function readPaymentMethodReference(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (value && typeof value === "object") {
    return readString((value as { id?: unknown }).id);
  }
  return null;
}

function readAccountHolderData(context: PaymentProviderContext | undefined): {
  customerId: string | null;
  accountId: string | null;
} {
  const holder = context?.account_holder as
    | {
        external_id?: unknown;
        data?: Record<string, unknown> | null;
      }
    | undefined;
  const data = holder?.data ?? {};
  return {
    customerId:
      readString(data.customer_id) ??
      readString(holder?.external_id) ??
      readString(context?.customer?.id),
    accountId: readString(data.account_id),
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export default class StoreCreditPaymentProvider extends AbstractPaymentProvider<
  Record<string, unknown>
> {
  static identifier = "store_credit";

  constructor(cradle: Record<string, unknown>, options: Record<string, unknown>) {
    super(cradle, options);
  }

  static validateOptions() {
    // No configuration is required: the provider uses the loyalty plugin's
    // store-credit ledger inside the same Medusa application.
  }

  private get logger(): {
    warn?: (message: string) => void;
    error?: (message: string) => void;
  } {
    return ((this.container as { logger?: unknown }).logger ?? {}) as {
      warn?: (message: string) => void;
      error?: (message: string) => void;
    };
  }

  private storeCredit(): StoreCreditServiceLike {
    return this.container.store_credit as StoreCreditServiceLike;
  }

  private query(): QueryLike {
    return this.container[ContainerRegistrationKeys.QUERY] as QueryLike;
  }

  private locking(): LockingServiceLike {
    return this.container[Modules.LOCKING] as LockingServiceLike;
  }

  private async withLock<T>(key: string, run: () => Promise<T>): Promise<T> {
    const locking = this.locking();
    const ownerId = `store-credit:${randomUUID()}`;
    const lockKey = `store-credit-payment:${key}`;
    const deadline = Date.now() + 10_000;

    for (;;) {
      try {
        await locking.acquire(lockKey, { expire: 30, ownerId });
        break;
      } catch (error) {
        if (Date.now() >= deadline) throw error;
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
    }

    try {
      return await run();
    } finally {
      await locking.release(lockKey, { ownerId }).catch((error) => {
        this.logger.warn?.(
          `store-credit: could not release lock ${lockKey}: ${errorMessage(error)}`,
        );
      });
    }
  }

  private async findTransaction(
    reference: string,
    referenceId: string,
  ): Promise<AccountTransactionRecord | null> {
    const { data } = await this.query().graph({
      entity: "account_transaction",
      fields: ["id", "account_id", "type", "amount", "reference", "reference_id"],
      filters: { reference, reference_id: referenceId },
      pagination: { take: 1 },
    });
    return (data as AccountTransactionRecord[])[0] ?? null;
  }

  private async listAccounts(
    filters: Record<string, unknown>,
  ): Promise<StoreCreditAccountRecord[]> {
    return (await this.storeCredit().listStoreCreditAccounts(filters)) ?? [];
  }

  private async resolveAccount(input: {
    data: StoreCreditSessionData;
    context?: PaymentProviderContext;
    currencyCode?: string;
  }): Promise<StoreCreditAccountRecord> {
    const holder = readAccountHolderData(input.context);
    const customerId =
      readString(input.data.customer_id) ?? holder.customerId ?? null;
    const accountId =
      readString(input.data.account_id) ??
      readPaymentMethodReference(input.data.payment_method) ??
      holder.accountId;

    let account: StoreCreditAccountRecord | undefined;
    if (accountId) {
      const accounts = await this.listAccounts({ id: accountId });
      account = accounts.find((entry) => entry.id === accountId);
      if (!account) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          "The store credit account for this subscription was not found.",
        );
      }
      if (customerId && account.customer_id && account.customer_id !== customerId) {
        throw new MedusaError(
          MedusaError.Types.NOT_ALLOWED,
          "That store credit account does not belong to this customer.",
        );
      }
    } else if (customerId) {
      const accounts = await this.listAccounts({ customer_id: customerId });
      account =
        accounts.find(
          (entry) =>
            !input.currencyCode ||
            entry.currency_code.toLowerCase() ===
              input.currencyCode.toLowerCase(),
        ) ?? accounts[0];
    }

    if (!account) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "No store credit account was found for this customer.",
      );
    }

    if (
      input.currencyCode &&
      account.currency_code.toLowerCase() !== input.currencyCode.toLowerCase()
    ) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        `Store credit is held in ${account.currency_code.toUpperCase()} and cannot pay a ${input.currencyCode.toUpperCase()} charge.`,
      );
    }

    return account;
  }

  private async debitCharge(input: {
    data: StoreCreditSessionData;
    context?: PaymentProviderContext;
    currencyCode: string;
    amount: unknown;
  }): Promise<{
    account: StoreCreditAccountRecord;
    transaction: AccountTransactionRecord;
    chargeKey: string;
    amount: number;
  }> {
    const chargeKey =
      readString(input.data.charge_key) ??
      readString(input.context?.idempotency_key) ??
      readString(input.context?.session_id) ??
      `charge:${randomUUID()}`;
    const amount = readAmount(input.amount);

    if (!(amount > 0)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The store credit charge amount must be greater than zero.",
      );
    }

    return await this.withLock(chargeKey, async () => {
      const existing = await this.findTransaction(
        STORE_CREDIT_PAYMENT_REFERENCE,
        chargeKey,
      );
      const account = await this.resolveAccount({
        data: input.data,
        context: input.context,
        currencyCode: input.currencyCode,
      });

      if (existing) {
        return { account, transaction: existing, chargeKey, amount };
      }

      const stats = await this.storeCredit().retrieveAccountStats({
        account_id: account.id,
      });
      const balance = readAmount(stats.balance);
      if (balance < amount) {
        throw new MedusaError(
          MedusaError.Types.INVALID_DATA,
          `Not enough store credit: the balance is ${balance.toFixed(2)} ${account.currency_code.toUpperCase()} and this charge is ${amount.toFixed(2)} ${account.currency_code.toUpperCase()}.`,
        );
      }

      const note =
        readString(input.data.note) ??
        (chargeKey.startsWith("renewal:") ? RENEWAL_NOTE : PAYMENT_NOTE);
      const [transaction] = await this.storeCredit().debitAccounts([
        {
          account_id: account.id,
          amount: MathBN.convert(amount),
          reference: STORE_CREDIT_PAYMENT_REFERENCE,
          reference_id: chargeKey,
          note,
        },
      ]);

      if (!transaction?.id) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          "Store credit debit did not return a transaction.",
        );
      }

      return { account, transaction, chargeKey, amount };
    });
  }

  private async creditRefund(input: {
    accountId: string;
    amount: number;
    refundKey: string;
    note?: string;
  }): Promise<AccountTransactionRecord> {
    if (!(input.amount > 0)) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The store credit refund amount must be greater than zero.",
      );
    }

    return await this.withLock(`refund:${input.refundKey}`, async () => {
      const existing = await this.findTransaction(
        STORE_CREDIT_REFUND_REFERENCE,
        input.refundKey,
      );
      if (existing) return existing;

      const [transaction] = await this.storeCredit().creditAccounts([
        {
          account_id: input.accountId,
          amount: MathBN.convert(input.amount),
          reference: STORE_CREDIT_REFUND_REFERENCE,
          reference_id: input.refundKey,
          note: input.note ?? REFUND_NOTE,
        },
      ]);

      if (!transaction?.id) {
        throw new MedusaError(
          MedusaError.Types.UNEXPECTED_STATE,
          "Store credit refund did not return a transaction.",
        );
      }

      return transaction;
    });
  }

  private captureData(
    data: StoreCreditSessionData | undefined,
    charged: {
      account: StoreCreditAccountRecord;
      transaction: AccountTransactionRecord;
      chargeKey: string;
      amount: number;
    },
    currencyCode: string,
  ): StoreCreditSessionData {
    return {
      ...(data ?? {}),
      id: charged.chargeKey,
      account_id: charged.account.id,
      customer_id: charged.account.customer_id ?? data?.customer_id,
      currency_code: currencyCode.toLowerCase(),
      payment_method: data?.payment_method ?? charged.account.id,
      charge_key: charged.chargeKey,
      transaction_id: charged.transaction.id,
      amount: charged.amount,
      status: "captured",
    };
  }

  async initiatePayment(
    input: InitiatePaymentInput,
  ): Promise<InitiatePaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    const account = await this.resolveAccount({
      data,
      context: input.context,
      currencyCode: input.currency_code,
    });
    const amount = readAmount(input.amount);
    const chargeKey =
      readString(data.charge_key) ??
      readString(input.context?.idempotency_key) ??
      readString(input.context?.session_id) ??
      `charge:${randomUUID()}`;

    return {
      id: readString(input.context?.session_id) ?? chargeKey,
      status: "pending",
      data: {
        ...data,
        id: chargeKey,
        account_id: account.id,
        customer_id: account.customer_id ?? data.customer_id,
        currency_code: input.currency_code.toLowerCase(),
        payment_method: account.id,
        charge_key: chargeKey,
        amount,
        status: "pending",
      },
    };
  }

  async authorizePayment(
    input: AuthorizePaymentInput,
  ): Promise<AuthorizePaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    const currencyCode =
      readString(data.currency_code) ??
      readString(input.context?.account_holder?.data?.currency_code) ??
      "";
    if (!currencyCode) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The store credit payment session is missing its currency.",
      );
    }

    const charged = await this.debitCharge({
      data,
      context: input.context,
      currencyCode,
      amount: data.amount,
    });

    return {
      status: "captured",
      data: this.captureData(data, charged, currencyCode),
    };
  }

  async capturePayment(
    input: CapturePaymentInput,
  ): Promise<CapturePaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    if (readString(data.transaction_id)) {
      return { data };
    }

    const currencyCode = readString(data.currency_code) ?? "";
    const charged = await this.debitCharge({
      data,
      context: input.context,
      currencyCode,
      amount: data.amount,
    });

    return { data: this.captureData(data, charged, currencyCode) };
  }

  async cancelPayment(
    input: CancelPaymentInput,
  ): Promise<CancelPaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    const accountId = readString(data.account_id) ?? readPaymentMethodReference(data.payment_method);
    const transactionId = readString(data.transaction_id);
    const chargeKey = readString(data.charge_key) ?? readString(data.id);

    if (!transactionId || !accountId || !chargeKey) {
      return { data: { ...data, status: "canceled" } };
    }

    const refunded = readAmount(data.refunded_amount);
    const chargeAmount = readAmount(data.amount);
    const remaining = Math.max(0, chargeAmount - refunded);
    if (remaining > 0) {
      await this.creditRefund({
        accountId,
        amount: remaining,
        refundKey: `cancel:${chargeKey}`,
        note: "Canceled subscription payment",
      });
    }

    return {
      data: {
        ...data,
        status: "canceled",
        refunded_amount: refunded + remaining,
      },
    };
  }

  async deletePayment(input: DeletePaymentInput): Promise<DeletePaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    if (readString(data.transaction_id)) {
      const canceled = await this.cancelPayment(input);
      return { data: canceled.data };
    }
    return { data };
  }

  async refundPayment(input: RefundPaymentInput): Promise<RefundPaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    const accountId = readString(data.account_id) ?? readPaymentMethodReference(data.payment_method);
    const chargeKey =
      readString(data.charge_key) ?? readString(data.id) ?? readString(input.context?.idempotency_key);
    if (!accountId || !chargeKey) {
      throw new MedusaError(
        MedusaError.Types.INVALID_DATA,
        "The store credit payment cannot be refunded without its account and charge reference.",
      );
    }

    const amount = readAmount(input.amount);
    const refundKey =
      readString(input.context?.idempotency_key) ??
      `refund:${chargeKey}:${amount.toFixed(2)}`;
    const transaction = await this.creditRefund({
      accountId,
      amount,
      refundKey,
    });

    return {
      data: {
        ...data,
        refunded_amount: readAmount(data.refunded_amount) + amount,
        last_refund_transaction_id: transaction.id,
      },
    };
  }

  async retrievePayment(
    input: RetrievePaymentInput,
  ): Promise<RetrievePaymentOutput> {
    return { data: input.data };
  }

  async updatePayment(input: UpdatePaymentInput): Promise<UpdatePaymentOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    const account = await this.resolveAccount({
      data,
      context: input.context,
      currencyCode: input.currency_code,
    });
    return {
      status: readString(data.transaction_id) ? "captured" : "pending",
      data: {
        ...data,
        account_id: account.id,
        customer_id: account.customer_id ?? data.customer_id,
        currency_code: input.currency_code.toLowerCase(),
        amount: readAmount(input.amount),
      },
    };
  }

  async getPaymentStatus(
    input: GetPaymentStatusInput,
  ): Promise<GetPaymentStatusOutput> {
    const data = (input.data ?? {}) as StoreCreditSessionData;
    return {
      status: readString(data.transaction_id) ? "captured" : "pending",
      data,
    };
  }

  async getWebhookActionAndData(
    _data: ProviderWebhookPayload["payload"],
  ): Promise<WebhookActionResult> {
    return {
      action: "not_supported",
      data: { session_id: "", amount: MathBN.convert(0) },
    };
  }

  async createAccountHolder(
    input: CreateAccountHolderInput,
  ): Promise<CreateAccountHolderOutput> {
    const customer = input.context.customer;
    return {
      id: customer.id,
      data: {
        customer_id: customer.id,
        email: customer.email,
      },
    };
  }

  async updateAccountHolder(
    input: UpdateAccountHolderInput,
  ): Promise<UpdateAccountHolderOutput> {
    return { data: input.context.account_holder.data };
  }

  async deleteAccountHolder(
    _input: DeleteAccountHolderInput,
  ): Promise<DeleteAccountHolderOutput> {
    return {};
  }

  async listPaymentMethods(
    input: ListPaymentMethodsInput,
  ): Promise<ListPaymentMethodsOutput> {
    const { customerId } = readAccountHolderData(input.context);
    if (!customerId) return [];

    const accounts = await this.listAccounts({ customer_id: customerId });
    const methods: Array<{ id: string; data: Record<string, unknown> }> = [];
    for (const account of accounts) {
      const stats = await this.storeCredit().retrieveAccountStats({
        account_id: account.id,
      });
      methods.push({
        id: account.id,
        data: {
          type: "store_credit",
          account_id: account.id,
          customer_id: customerId,
          currency_code: account.currency_code,
          balance: readAmount(stats.balance),
          created: account.created_at
            ? Math.floor(new Date(account.created_at).getTime() / 1000)
            : null,
        },
      });
    }
    return methods;
  }

  async savePaymentMethod(): Promise<{ id: string }> {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Store credit is managed from the store credit ledger.",
    );
  }

  async deletePaymentMethod(): Promise<Record<string, unknown>> {
    throw new MedusaError(
      MedusaError.Types.NOT_ALLOWED,
      "Store credit is managed from the store credit ledger.",
    );
  }
}
