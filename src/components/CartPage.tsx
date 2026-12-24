import { For, Loading, Show, createMemo } from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";


import { accountQuery, cartQuery } from "../lib/queries";
import { syncBetterStackUser } from "../lib/betterstack";
import { removeCartItem, updateCartItem } from "../lib/shop";
import { formatMoney } from "../lib/money";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import shopCss from "../styles/shop.css?raw";

function CartContent() {
  const cart = useQuery(cartQuery);
  const account = useQuery(accountQuery);
  const queryClient = useQueryClient();
  syncBetterStackUser(() => account.data);

  const update = useMutation(() => ({
    mutationFn: (input: { itemId: string; quantity: number }) =>
      updateCartItem(input),
    onSuccess: (next) => {
      queryClient.setQueryData(cartQuery().queryKey, next);
    },
  }));

  const remove = useMutation(() => ({
    mutationFn: (itemId: string) => removeCartItem(itemId),
    onSuccess: (next) => {
      queryClient.setQueryData(cartQuery().queryKey, next);
    },
  }));

  const pending = createMemo(() => update.isPending || remove.isPending);
  const errorMessage = createMemo(() => {
    const error = update.error ?? remove.error;
    if (!error) return null;
    return error instanceof Error ? error.message : String(error);
  });

  return (
    <Show
      when={cart.data}
      fallback={
        <div class="cart-empty">
          <p>Your cart is empty.</p>
          <AppLink to="/things" class="shop-link">
            Browse the shop
          </AppLink>
        </div>
      }
    >
      {(cartView) => (
        <Show
          when={cartView().items.length > 0}
          fallback={
            <div class="cart-empty">
              <p>Your cart is empty.</p>
              <AppLink to="/things" class="shop-link">
                Browse the shop
              </AppLink>
            </div>
          }
        >
          <div class="cart-layout">
            <ul class="cart-lines">
              <For each={cartView().items}>
                {(item) => (
                  <li class="cart-line">
                    <div class="cart-line-media">
                      <Show
                        when={item.thumbnail}
                        fallback={<span class="shop-card-placeholder">acw</span>}
                      >
                        {(src) => (
                          <img
                            src={src()}
                            alt=""
                            loading="lazy"
                            decoding="async"
                          />
                        )}
                      </Show>
                    </div>
                    <div class="cart-line-info">
                      <h2>{item.title}</h2>
                      <Show when={item.variantTitle}>
                        {(variantTitle) => (
                          <p class="cart-line-variant">{variantTitle()}</p>
                        )}
                      </Show>
                      <p class="cart-line-unit">
                        {formatMoney(item.unitPrice, cartView().currencyCode)}{" "}
                        each
                      </p>
                    </div>
                    <div class="cart-line-qty" role="group" aria-label="Quantity">
                      <button
                        type="button"
                        aria-label={`Decrease quantity of ${item.title}`}
                        onClick={() =>
                          update.mutate({
                            itemId: item.id,
                            quantity: item.quantity - 1,
                          })
                        }
                        disabled={pending()}
                      >
                        −
                      </button>
                      <span>{item.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase quantity of ${item.title}`}
                        onClick={() =>
                          update.mutate({
                            itemId: item.id,
                            quantity: item.quantity + 1,
                          })
                        }
                        disabled={pending()}
                      >
                        +
                      </button>
                    </div>
                    <span class="cart-line-total">
                      {formatMoney(item.total, cartView().currencyCode)}
                    </span>
                    <button
                      type="button"
                      class="cart-remove caps"
                      onClick={() => remove.mutate(item.id)}
                      disabled={pending()}
                    >
                      Remove
                    </button>
                  </li>
                )}
              </For>
            </ul>

            <aside class="cart-summary" aria-label="Cart summary">
              <div class="cart-summary-row">
                <span class="caps">Items</span>
                <span>{cartView().itemCount}</span>
              </div>
              <div class="cart-summary-row">
                <span class="caps">Subtotal</span>
                <span>
                  {formatMoney(cartView().subtotal, cartView().currencyCode)}
                </span>
              </div>
              <div class="cart-summary-row cart-summary-total">
                <span class="caps">Total</span>
                <span>
                  {formatMoney(cartView().total, cartView().currencyCode)}
                </span>
              </div>
              <p class="cart-checkout-note">
                Checkout is not connected yet. Your cart is saved to this
                account.
              </p>
              <AppLink to="/things" class="shop-link">
                Continue shopping
              </AppLink>
            </aside>
          </div>
          <Show when={errorMessage()}>
            {(message) => (
              <p class="shop-error shop-error-block" role="alert">
                {message()}
              </p>
            )}
          </Show>
        </Show>
      )}
    </Show>
  );
}

export default function CartPage() {
  return (
    <main class="shop-page cart-page">
      <RouteStyles id="shop" css={shopCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">Curated Consumerism</p>
        <h1>Cart</h1>
        <p class="shop-lede">
          Your saved cart, tied to your account. Sign in is required to load it.
        </p>
      </header>
      <Loading fallback={<p class="shop-status">Loading your cart…</p>}>
        <CartContent />
      </Loading>
    </main>
  );
}
