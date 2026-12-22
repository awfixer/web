import { For, Show } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import type {
  AccountStoreCreditAccount,
  AccountStoreCreditTransaction,
} from "../../lib/account-types";
import { formatMoney } from "../../lib/money";
import { accountStoreCreditQuery } from "../../lib/queries";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

function referenceLabel(reference: string | null): string | null {
  if (!reference) return null;
  return reference
    .replaceAll("_", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function transactionLabel(
  transaction: AccountStoreCreditTransaction,
): string {
  if (transaction.note) return transaction.note;
  return (
    referenceLabel(transaction.reference) ??
    (transaction.type === "credit" ? "Store credit added" : "Store credit used")
  );
}

function StoreCreditAccountCard(props: {
  account: AccountStoreCreditAccount;
}) {
  const currencyCode = () => props.account.currencyCode;
  return (
    <li class="account-credit-account">
      <div class="account-credit-balance">
        <span class="account-credit-label caps">
          {props.account.balance === 0 ? "Balance" : "Available credit"}
        </span>
        <p class="account-credit-amount">
          {formatMoney(props.account.balance, currencyCode())}
        </p>
        <p class="account-muted account-credit-meta">
          {currencyCode().toUpperCase()} / updated{" "}
          <AccountTime value={props.account.updatedAt} />
        </p>
      </div>
      <Show
        when={props.account.transactions.length > 0}
        fallback={<p class="account-muted">No activity yet.</p>}
      >
        <details class="account-disclosure">
          <summary class="account-disclosure-summary">
            Recent activity ({props.account.transactions.length})
          </summary>
          <ul class="account-ledger">
            <For each={props.account.transactions}>
              {(transaction) => (
                <li class="account-ledger-row">
                  <span class="account-ledger-copy">
                    <span class="account-ledger-title">
                      {transactionLabel(transaction)}
                    </span>
                    <span class="account-muted account-ledger-date">
                      <AccountTime value={transaction.createdAt} />
                    </span>
                  </span>
                  <span
                    class={[
                      "account-ledger-amount",
                      { "is-debit": transaction.type === "debit" },
                    ]}
                  >
                    <span class="sr-only">
                      {transaction.type === "credit" ? "Credit" : "Debit"}{" "}
                    </span>
                    {transaction.type === "credit" ? "+" : "−"}
                    {formatMoney(transaction.amount, currencyCode())}
                  </span>
                </li>
              )}
            </For>
          </ul>
        </details>
      </Show>
    </li>
  );
}

export default function StoreCreditPanel() {
  const credit = useQuery(accountStoreCreditQuery);
  const loadingMessage = () =>
    credit.isError
      ? "Store credit could not be loaded right now."
      : "Loading store credit…";

  return (
    <AccountPanel id="account-store-credit" title="Store credit">
      <Show
        when={credit.data}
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
                when={view().accounts.length > 0}
                fallback={
                  <div class="account-empty">
                    <p class="account-muted">No store credit yet.</p>
                    <p class="account-muted">
                      Store credit and refunds will show up here.
                    </p>
                  </div>
                }
              >
                <ul class="account-balance-list">
                  <For each={view().accounts}>
                    {(account) => <StoreCreditAccountCard account={account} />}
                  </For>
                </ul>
              </Show>
            </Show>
          </Show>
        )}
      </Show>
    </AccountPanel>
  );
}
