import { For, Show } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import type { AccountSubscription } from "../../lib/account-types";
import { formatMoney } from "../../lib/money";
import { accountSubscriptionsQuery } from "../../lib/queries";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  paused: "Paused",
  cancelled: "Canceled",
  canceled: "Canceled",
  past_due: "Past due",
};

function priceLabel(subscription: AccountSubscription): string | null {
  if (subscription.unitPrice === null || !subscription.currencyCode) {
    return null;
  }
  return formatMoney(subscription.unitPrice, subscription.currencyCode);
}

export default function SubscriptionsPanel() {
  const subscriptions = useQuery(accountSubscriptionsQuery);
  const loadingMessage = () =>
    subscriptions.isError
      ? "Your subscriptions could not be loaded right now."
      : "Loading subscriptions…";

  return (
    <AccountPanel id="account-subscriptions" title="Subscriptions">
      <Show
        when={subscriptions.data}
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
                when={view().subscriptions.length > 0}
                fallback={
                  <p class="account-muted">No subscriptions yet.</p>
                }
              >
                <ul class="account-list">
                  <For each={view().subscriptions}>
                    {(subscription) => (
                      <li class="account-list-row">
                        <div class="account-list-copy">
                          <span class="account-list-title">
                            {subscription.productTitle ?? "Subscription"}
                          </span>
                          <Show when={subscription.variantTitle}>
                            {(variant) => (
                              <span class="account-muted">
                                {variant()}
                              </span>
                            )}
                          </Show>
                          <span class="account-muted account-list-meta">
                            {subscription.reference} /{" "}
                            {subscription.frequencyLabel}
                            <Show when={priceLabel(subscription)}>
                              {(price) => <> / {price()}</>}
                            </Show>
                          </span>
                          <Show when={subscription.skipNextCycle}>
                            <span class="account-muted account-list-meta">
                              Next delivery skipped.
                            </span>
                          </Show>
                          <Show
                            when={
                              subscription.isTrial && subscription.trialEndsAt
                            }
                          >
                            <span class="account-muted account-list-meta">
                              Trial ends{" "}
                              <AccountTime value={subscription.trialEndsAt} />.
                            </span>
                          </Show>
                          <Show
                            when={
                              subscription.nextRenewalAt &&
                              !subscription.skipNextCycle &&
                              subscription.status !== "cancelled"
                            }
                          >
                            <span class="account-muted account-list-meta">
                              Next renewal{" "}
                              <AccountTime value={subscription.nextRenewalAt} />
                              .
                            </span>
                          </Show>
                        </div>
                        <span class="account-tag caps">
                          {STATUS_LABELS[subscription.status] ??
                            subscription.status.replaceAll("_", " ")}
                        </span>
                      </li>
                    )}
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
