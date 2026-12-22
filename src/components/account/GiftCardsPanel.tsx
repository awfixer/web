import { For, Show } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import { formatMoney } from "../../lib/money";
import { accountGiftCardsQuery } from "../../lib/queries";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

const GIFT_CARD_STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  redeemed: "Redeemed",
};

export default function GiftCardsPanel() {
  const giftCards = useQuery(accountGiftCardsQuery);
  const loadingMessage = () =>
    giftCards.isError
      ? "Your gift cards could not be loaded right now."
      : "Loading gift cards…";

  return (
    <AccountPanel id="account-gift-cards" title="Gift cards">
      <Show
        when={giftCards.data}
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
                when={view().giftCards.length > 0}
                fallback={<p class="account-muted">No gift cards yet.</p>}
              >
                <ul class="account-list">
                  <For each={view().giftCards}>
                    {(giftCard) => (
                      <li class="account-list-row">
                        <div class="account-list-copy">
                          <span class="account-gift-code">
                            {giftCard.code}
                          </span>
                          <span class="account-muted account-list-meta">
                            {formatMoney(
                              giftCard.value,
                              giftCard.currencyCode,
                            )}
                            {giftCard.expiresAt ? (
                              <>
                                {" "}
                                / expires{" "}
                                <AccountTime value={giftCard.expiresAt} />
                              </>
                            ) : null}
                          </span>
                          <Show when={giftCard.note}>
                            {(note) => (
                              <span class="account-muted account-list-meta">
                                {note()}
                              </span>
                            )}
                          </Show>
                        </div>
                        <span class="account-tag caps">
                          {GIFT_CARD_STATUS_LABELS[giftCard.status] ??
                            giftCard.status}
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
