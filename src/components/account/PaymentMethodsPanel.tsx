import { For, Show, createSignal, onSettled } from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { env } from "virtual:solid-env/client";

import {
  deleteAccountPaymentMethodAction,
  setDefaultAccountPaymentMethodAction,
} from "../../lib/account-actions";
import type { AccountPaymentMethod } from "../../lib/account-types";
import { accountPaymentMethodsQuery } from "../../lib/queries";
import AccountPanel from "./AccountPanel";
import StripeCardForm from "./StripeCardForm";
import StripeCashAppForm from "./StripeCashAppForm";

const BRAND_LABELS: Record<string, string> = {
  visa: "Visa",
  mastercard: "Mastercard",
  amex: "American Express",
  discover: "Discover",
  diners: "Diners Club",
  jcb: "JCB",
  unionpay: "UnionPay",
  cashapp: "Cash App Pay",
};

const METHOD_LABELS: Record<string, string> = {
  card: "Card",
  cashapp: "Cash App Pay",
};

function brandLabel(brand: string): string {
  return (
    BRAND_LABELS[brand.toLowerCase()] ??
    brand.charAt(0).toUpperCase() + brand.slice(1)
  );
}

function methodLabel(type: string): string {
  return METHOD_LABELS[type.toLowerCase()] ?? type;
}

function expiryLabel(method: AccountPaymentMethod): string | null {
  if (method.expMonth === null || method.expYear === null) return null;
  return `${String(method.expMonth).padStart(2, "0")}/${String(
    method.expYear,
  ).slice(-2)}`;
}

function methodMeta(method: AccountPaymentMethod): string | null {
  if (method.type === "cashapp") {
    const parts = [method.cashtag, method.holderName].filter(
      (part): part is string => Boolean(part && part.trim()),
    );
    return parts.length > 0 ? parts.join(" / ") : null;
  }
  const parts = [methodLabel(method.type)];
  const expiry = expiryLabel(method);
  if (expiry) parts.push(`expires ${expiry}`);
  if (method.holderName) parts.push(method.holderName);
  return parts.join(" / ");
}

function errorText(error: unknown): string | null {
  if (!error) return null;
  return error instanceof Error ? error.message : String(error);
}

type AddMethod = "card" | "cashapp";

export default function PaymentMethodsPanel(props: {
  paymentSetupType?: string;
  paymentSetupStatus?: string;
}) {
  const paymentMethods = useQuery(accountPaymentMethodsQuery);
  const queryClient = useQueryClient();
  const [adding, setAdding] = createSignal<AddMethod | null>(null);
  const [status, setStatus] = createSignal<string | null>(null);
  const [deleteId, setDeleteId] = createSignal<string | null>(null);
  const [defaultingId, setDefaultingId] = createSignal<string | null>(null);
  const [actionError, setActionError] = createSignal<string | null>(null);

  const remove = useMutation(() => ({
    mutationFn: (paymentMethodId: string) =>
      deleteAccountPaymentMethodAction(paymentMethodId),
    onSuccess: (view) => {
      queryClient.setQueryData(accountPaymentMethodsQuery().queryKey, view);
      setDeleteId(null);
      setActionError(null);
      setStatus("Payment method removed.");
    },
    onError: (error) => {
      setActionError(
        errorText(error) ?? "Could not remove the payment method.",
      );
    },
  }));

  const makeDefault = useMutation(() => ({
    mutationFn: (paymentMethodId: string) =>
      setDefaultAccountPaymentMethodAction(paymentMethodId),
    onSuccess: (view) => {
      queryClient.setQueryData(accountPaymentMethodsQuery().queryKey, view);
      setDefaultingId(null);
      setActionError(null);
      setStatus("Default payment method updated.");
    },
    onError: (error) => {
      setDefaultingId(null);
      setActionError(
        errorText(error) ?? "Could not update the default payment method.",
      );
    },
  }));

  onSettled(() => {
    if (props.paymentSetupType !== "cashapp") return;
    if (props.paymentSetupStatus === "succeeded") {
      setStatus("Cash App Pay saved.");
      void queryClient.invalidateQueries({
        queryKey: accountPaymentMethodsQuery().queryKey,
      });
    } else if (props.paymentSetupStatus === "processing") {
      setStatus(
        "Cash App Pay authorization is still processing. Refresh in a moment.",
      );
      void queryClient.invalidateQueries({
        queryKey: accountPaymentMethodsQuery().queryKey,
      });
    } else if (props.paymentSetupStatus) {
      setActionError("Cash App Pay was not saved. Try again.");
    }
  });

  async function methodSaved(message: string) {
    await queryClient.invalidateQueries({
      queryKey: accountPaymentMethodsQuery().queryKey,
    });
    setAdding(null);
    setActionError(null);
    setStatus(message);
  }

  function openAdding(method: AddMethod) {
    setStatus(null);
    setActionError(null);
    setDeleteId(null);
    setAdding(method);
  }

  const loadingMessage = () =>
    paymentMethods.isError
      ? "Your payment methods could not be loaded right now."
      : "Loading payment methods…";

  return (
    <AccountPanel id="account-payment-methods" title="Payment methods" wide>
      <Show
        when={paymentMethods.data}
        fallback={
          <p class="account-muted" role="status">
            {loadingMessage()}
          </p>
        }
      >
        {(view) => (
          <Show
            when={view().configured}
            fallback={
              <p class="account-muted">
                The shop backend is not configured yet.
              </p>
            }
          >
            <Show
              when={!view().error}
              fallback={
                <p class="shop-error" role="alert">
                  {view().error}
                </p>
              }
            >
              <Show
                when={view().enabled}
                fallback={
                  <p class="account-muted">
                    Saved payment methods are not configured yet.
                  </p>
                }
              >
                <Show
                  when={env.VITE_STRIPE_PUBLISHABLE_KEY}
                  fallback={
                    <p class="account-muted">
                      Payment methods cannot be added right now.
                    </p>
                  }
                >
                  <Show
                    when={adding()}
                    fallback={
                      <div class="account-panel-toolbar">
                        <button
                          type="button"
                          class="account-button"
                          onClick={() => openAdding("card")}
                          disabled={remove.isPending || makeDefault.isPending}
                        >
                          Add card
                        </button>
                        <button
                          type="button"
                          class="account-button"
                          onClick={() => openAdding("cashapp")}
                          disabled={remove.isPending || makeDefault.isPending}
                        >
                          Add Cash App Pay
                        </button>
                      </div>
                    }
                  >
                    <div class="account-panel-toolbar">
                      <button
                        type="button"
                        class="account-button"
                        onClick={() => setAdding(null)}
                        disabled={remove.isPending || makeDefault.isPending}
                      >
                        Close
                      </button>
                    </div>
                    <Show when={adding() === "card"}>
                      <StripeCardForm
                        onSaved={() => methodSaved("Card saved.")}
                        onCancel={() => setAdding(null)}
                      />
                    </Show>
                    <Show when={adding() === "cashapp"}>
                      <StripeCashAppForm
                        onSaved={() => methodSaved("Cash App Pay saved.")}
                        onCancel={() => setAdding(null)}
                      />
                    </Show>
                  </Show>
                </Show>

                <Show when={status()}>
                  {(message) => (
                    <p class="account-muted" role="status">
                      {message()}
                    </p>
                  )}
                </Show>
                <Show when={actionError()}>
                  {(message) => (
                    <p class="shop-error" role="alert">
                      {message()}
                    </p>
                  )}
                </Show>

                <Show
                  when={view().paymentMethods.length > 0}
                  fallback={
                    <p class="account-muted">No saved payment methods yet.</p>
                  }
                >
                  <ul class="account-payment-list">
                    <For each={view().paymentMethods}>
                      {(method) => (
                        <li class="account-payment-row">
                          <div class="account-payment-copy">
                            <span class="account-payment-title">
                              <span class="account-payment-brand caps">
                                {brandLabel(method.brand)}
                              </span>
                              <Show when={method.last4}>
                                {(last4) => (
                                  <>
                                    <span aria-hidden="true">
                                      •••• {last4()}
                                    </span>
                                    <span class="sr-only">
                                      {" "}
                                      ending in {last4()}
                                    </span>
                                  </>
                                )}
                              </Show>
                              <Show when={method.isDefault}>
                                <span class="account-tag caps">Default</span>
                              </Show>
                            </span>
                            <Show when={methodMeta(method)}>
                              {(meta) => (
                                <span class="account-muted account-payment-meta">
                                  {meta()}
                                </span>
                              )}
                            </Show>
                          </div>
                          <div class="account-payment-actions">
                            <Show when={!method.isDefault}>
                              <button
                                type="button"
                                class="account-text-button"
                                onClick={() => {
                                  setStatus(null);
                                  setActionError(null);
                                  setDefaultingId(method.id);
                                  makeDefault.mutate(method.id);
                                }}
                                disabled={
                                  remove.isPending ||
                                  makeDefault.isPending ||
                                  deleteId() === method.id
                                }
                              >
                                {defaultingId() === method.id &&
                                makeDefault.isPending
                                  ? "Saving…"
                                  : "Set default"}
                              </button>
                            </Show>
                            <Show
                              when={deleteId() === method.id}
                              fallback={
                                <button
                                  type="button"
                                  class="account-text-button"
                                  onClick={() => {
                                    setStatus(null);
                                    setActionError(null);
                                    setDeleteId(method.id);
                                  }}
                                  disabled={
                                    remove.isPending ||
                                    makeDefault.isPending ||
                                    defaultingId() !== null
                                  }
                                >
                                  Remove
                                </button>
                              }
                            >
                              <span class="account-delete-confirm">
                                <span class="account-muted">
                                  Remove this payment method?
                                </span>
                                <button
                                  type="button"
                                  class="account-text-button account-text-button-danger"
                                  onClick={() => remove.mutate(method.id)}
                                  disabled={remove.isPending}
                                >
                                  {remove.isPending
                                    ? "Removing…"
                                    : "Confirm remove"}
                                </button>
                                <button
                                  type="button"
                                  class="account-text-button"
                                  onClick={() => setDeleteId(null)}
                                  disabled={remove.isPending}
                                >
                                  Cancel
                                </button>
                              </span>
                            </Show>
                          </div>
                        </li>
                      )}
                    </For>
                  </ul>
                </Show>
              </Show>
            </Show>
          </Show>
        )}
      </Show>
    </AccountPanel>
  );
}
