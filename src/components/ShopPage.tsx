import {
  For,
  Loading,
  Show,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
} from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";


import { accountQuery, cartQuery, shopCatalogQuery } from "../lib/queries";
import { syncBetterStackUser } from "../lib/betterstack";
import { addToCart } from "../lib/shop";
import { formatMoney } from "../lib/money";
import type { ShopProduct } from "../lib/shop-types";
import ShopSearchResults from "./ShopSearch";
import { dashHref, loginHref, signupHref, siteRedirectUrl } from "../lib/hosts";
import { currentHostname } from "../lib/runtime-url";
import AppLink from "./AppLink";

function ProductCard(props: { product: ShopProduct; signedIn: boolean }) {
  const queryClient = useQueryClient();
  const [selectedVariantId, setSelectedVariantId] = createSignal<string | null>(
    null,
  );
  const [added, setAdded] = createSignal(false);
  // Clear the "Added" timer when the card unmounts so it can't fire on a
  // gone component (list reorders, route changes).
  let addedTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
  onCleanup(() => globalThis.clearTimeout(addedTimer));

  const selectedVariant = createMemo(
    () =>
      props.product.variants.find(
        (variant) => variant.id === selectedVariantId(),
      ) ?? props.product.variants[0],
  );
  const priceLabel = createMemo(() => {
    const variant = selectedVariant();
    return variant && variant.amount != null
      ? formatMoney(variant.amount, variant.currencyCode)
      : "—";
  });

  const add = useMutation(() => ({
    mutationFn: (input: { variantId: string; quantity: number }) =>
      addToCart(input),
    onSuccess: (cart) => {
      queryClient.setQueryData(cartQuery().queryKey, cart);
      setAdded(true);
      globalThis.clearTimeout(addedTimer);
      addedTimer = globalThis.setTimeout(() => setAdded(false), 1600);
    },
  }));

  const addError = createMemo(() => {
    const error = add.error;
    if (!error) return null;
    return error instanceof Error ? error.message : String(error);
  });

  function handleAdd() {
    if (!props.signedIn) return;
    const variant = selectedVariant();
    if (!variant) return;
    add.mutate({ variantId: variant.id, quantity: 1 });
  }

  return (
    <article class="shop-card">
      <AppLink
        to="/things/item/$handle"
        params={{ handle: props.product.handle }}
        class="shop-card-media"
        aria-label={`View ${props.product.title}`}
      >
        <Show
          when={props.product.thumbnail}
          fallback={<span class="shop-card-placeholder">acw</span>}
        >
          {(src) => (
            <img
              src={src()}
              alt={props.product.title}
              loading="lazy"
              decoding="async"
            />
          )}
        </Show>
      </AppLink>
      <div class="shop-card-body">
        <div class="shop-card-head">
          <div class="shop-card-title">
            <h2>
              <AppLink
                to="/things/item/$handle"
                params={{ handle: props.product.handle }}
                class="shop-card-title-link"
              >
                {props.product.title}
              </AppLink>
            </h2>
            <Show when={props.product.isTestItem}>
              <span class="shop-test-badge caps">Test item</span>
            </Show>
          </div>
          <span class="shop-price">
            {priceLabel()}
            <Show when={props.product.subscriptionTier}>
              <span class="shop-price-cadence"> / month</span>
            </Show>
          </span>
        </div>
        <Show when={props.product.subscriptionTier}>
          <span class="shop-subscription-badge caps">Subscription</span>
        </Show>
        <Show when={props.product.description}>
          {(description) => <p class="shop-card-desc">{description()}</p>}
        </Show>
        <Show
          when={props.product.variants.length > 0}
          fallback={<p class="shop-card-unavailable">Currently unavailable</p>}
        >
          <div class="shop-card-actions">
            <Show
              when={!props.product.subscriptionTier}
              fallback={
                <a
                  href={dashHref(
                    `/subscriptions?plan=${props.product.subscriptionTier}`,
                    currentHostname(),
                  )}
                  class="shop-add shop-add-link"
                >
                  Subscribe
                </a>
              }
            >
              <Show when={props.product.variants.length > 1}>
                <label class="shop-variant-field">
                  <span class="sr-only">Choose variant</span>
                  <select
                    class="shop-variant-select"
                    value={selectedVariant()?.id ?? ""}
                    disabled={add.isPending}
                    onChange={(event) =>
                      setSelectedVariantId(event.currentTarget.value)
                    }
                  >
                    <For each={props.product.variants}>
                      {(variant) => (
                        <option value={variant.id}>{variant.title}</option>
                      )}
                    </For>
                  </select>
                </label>
              </Show>
              <Show
                when={props.signedIn}
                fallback={
                  <a
                    href={loginHref(siteRedirectUrl("/things", currentHostname()), currentHostname())}
                    class="shop-add shop-add-link"
                  >
                    Sign in to add
                  </a>
                }
              >
                <button
                  class="shop-add"
                  type="button"
                  onClick={handleAdd}
                  disabled={add.isPending || !selectedVariant()}
                >
                  {add.isPending
                    ? "Adding…"
                    : added()
                      ? "Added to cart"
                      : "Add to cart"}
                </button>
              </Show>
            </Show>
          </div>
          <Show when={addError()}>
            {(message) => (
              <p class="shop-error" role="alert">
                {message()}
              </p>
            )}
          </Show>
        </Show>
      </div>
    </article>
  );
}

function ShopContent(props: { searchQuery: string }) {
  const catalog = useQuery(shopCatalogQuery);
  const account = useQuery(accountQuery);
  const signedIn = createMemo(() => Boolean(account.data));
  syncBetterStackUser(() => account.data);

  return (
    <Show
      when={catalog.data.configured}
      fallback={
        <div class="shop-notice">
          <p class="shop-notice-title">The shop backend is not connected yet.</p>
          <p>
            Set <code>MEDUSA_BACKEND_URL</code> and{" "}
            <code>MEDUSA_PUBLISHABLE_KEY</code> to connect the Medusa store.
          </p>
        </div>
      }
    >
      <Show when={catalog.data.error}>
        {(message) => (
          <p class="shop-error shop-error-block" role="alert">
            {message()}
          </p>
        )}
      </Show>

      <Show when={!signedIn()}>
        <div class="shop-notice shop-notice-inline">
          <p>
            You need an account to add items to a cart or load a cart.{" "}
            <a
              href={loginHref(siteRedirectUrl("/things", currentHostname()), currentHostname())}
              class="shop-link"
            >
              Sign in
            </a>{" "}
            or{" "}
            <a
              href={signupHref(siteRedirectUrl("/things", currentHostname()), currentHostname())}
              class="shop-link"
            >
              create an account
            </a>
            .
          </p>
        </div>
      </Show>

      <Show
        when={props.searchQuery}
        fallback={
          <Show
            when={catalog.data.products.length > 0}
            fallback={<p class="shop-status">No products have been added yet.</p>}
          >
            <ul class="shop-grid">
              <For each={catalog.data.products}>
                {(product) => (
                  <li>
                    <ProductCard product={product} signedIn={signedIn()} />
                  </li>
                )}
              </For>
            </ul>
          </Show>
        }
      >
        {(query) => (
          <Loading fallback={<p class="shop-status">Searching the shop…</p>}>
            <ShopSearchResults query={query()} />
          </Loading>
        )}
      </Show>
    </Show>
  );
}

export default function ShopPage() {
  const [query, setQuery] = createSignal("");
  const [debouncedQuery, setDebouncedQuery] = createSignal("");

  createEffect(
    () => query(),
    (value) => {
      const timer = globalThis.setTimeout(() => {
        setDebouncedQuery(value.trim());
      }, 250);
      return () => globalThis.clearTimeout(timer);
    },
  );

  return (
    <main class="shop-page">
      <header class="shop-header">
        <p class="shop-kicker caps">Things</p>
        <h1>Curated Consumerism</h1>
        <p class="shop-lede">
          Small objects from the acw workshop, fulfilled by Medusa. Sign in to
          keep a cart tied to your account.
        </p>
        <search class="shop-search">
          <label class="sr-only" for="shop-search-input">
            Search the shop
          </label>
          <input
            id="shop-search-input"
            class="shop-search-input"
            name="q"
            type="search"
            placeholder="Search products…"
            value={query()}
            onInput={(event) => setQuery(event.currentTarget.value)}
          />
          <Show when={query()}>
            <button
              type="button"
              class="shop-search-clear caps"
              onClick={() => {
                setQuery("");
                setDebouncedQuery("");
              }}
            >
              Clear
            </button>
          </Show>
        </search>
      </header>
      <Loading fallback={<p class="shop-status">Loading the shop…</p>}>
        <ShopContent searchQuery={debouncedQuery()} />
      </Loading>
    </main>
  );
}
