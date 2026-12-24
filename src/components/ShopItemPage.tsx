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


import { accountQuery, cartQuery, shopProductQuery } from "../lib/queries";
import { syncBetterStackUser } from "../lib/betterstack";
import { addToCart } from "../lib/shop";
import { formatMoney } from "../lib/money";
import type { ShopProduct } from "../lib/shop-types";
import { ArrowLeft } from "./Arrow";
import { dashHref, loginHref, signupHref, siteRedirectUrl } from "../lib/hosts";
import { currentHostname } from "../lib/runtime-url";
import AppLink from "./AppLink";

function ShopItemDetail(props: { product: ShopProduct }) {
  const queryClient = useQueryClient();
  const account = useQuery(accountQuery);
  const signedIn = createMemo(() => Boolean(account.data));
  syncBetterStackUser(() => account.data);
  const [selectedVariantId, setSelectedVariantId] = createSignal<string | null>(
    null,
  );
  const [selectedImage, setSelectedImage] = createSignal<string | null>(null);
  const [added, setAdded] = createSignal(false);
  // Clear the "Added" timer when the page unmounts.
  let addedTimer: ReturnType<typeof globalThis.setTimeout> | undefined;
  onCleanup(() => globalThis.clearTimeout(addedTimer));

  createEffect(
    () => props.product.id,
    () => {
      setSelectedVariantId(null);
      setSelectedImage(null);
      setAdded(false);
    },
  );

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
  const images = createMemo(() => {
    const list = props.product.images;
    if (props.product.thumbnail && !list.includes(props.product.thumbnail)) {
      return [props.product.thumbnail, ...list];
    }
    return list;
  });
  const activeImage = createMemo(
    () => selectedImage() ?? images()[0] ?? props.product.thumbnail,
  );
  const itemPath = createMemo(() => `/things/item/${props.product.handle}`);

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
    if (!signedIn()) return;
    const variant = selectedVariant();
    if (!variant) return;
    add.mutate({ variantId: variant.id, quantity: 1 });
  }

  return (
    <div class="shop-item-detail">
      <div class="shop-item-layout">
        <div class="shop-item-media">
          <div class="shop-item-main-media">
            <Show
              when={activeImage()}
              fallback={<span class="shop-card-placeholder">acw</span>}
            >
              {(src) => (
                <img
                  src={src()}
                  alt={props.product.title}
                  fetchpriority="high"
                  decoding="async"
                />
              )}
            </Show>
          </div>
          <Show when={images().length > 1}>
            <div
              class="shop-item-thumbs"
              role="group"
              aria-label="Product images"
            >
              <For each={images()}>
                {(src, index) => (
                  <button
                    type="button"
                    class={[
                      "shop-item-thumb",
                      { "is-selected": activeImage() === src },
                    ]}
                    aria-label={`View image ${index() + 1}`}
                    aria-pressed={activeImage() === src ? "true" : "false"}
                    onClick={() => setSelectedImage(src)}
                  >
                    <img src={src} alt="" loading="lazy" decoding="async" />
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>

        <div class="shop-item-info">
          <p class="shop-kicker caps">Things / Item</p>
          <div class="shop-item-heading">
            <h1 class="shop-item-title">{props.product.title}</h1>
            <Show when={props.product.isTestItem}>
              <span class="shop-test-badge caps">Test item</span>
            </Show>
          </div>
          <p class="shop-item-price">
            {priceLabel()}
            <Show when={props.product.subscriptionTier}>
              <span class="shop-price-cadence"> / month</span>
            </Show>
          </p>
          <Show when={props.product.subscriptionTier}>
            <span class="shop-subscription-badge caps">Subscription</span>
          </Show>
          <Show when={props.product.description}>
            {(description) => (
              <p class="shop-item-desc">{description()}</p>
            )}
          </Show>

          <Show
            when={props.product.variants.length > 0}
            fallback={
              <p class="shop-card-unavailable">Currently unavailable</p>
            }
          >
            <div class="shop-item-buy">
              <Show
                when={!props.product.subscriptionTier}
                fallback={
                  <>
                    <a
                      href={dashHref(
                        `/subscriptions?plan=${props.product.subscriptionTier}`,
                        currentHostname(),
                      )}
                      class="shop-add shop-add-link"
                    >
                      Subscribe to {props.product.title}
                    </a>
                    <p class="shop-item-note">
                      Billed monthly. Pay with store credit or a saved card, and
                      manage or cancel from the dashboard. Your account is
                      required to subscribe.
                    </p>
                  </>
                }
              >
                <Show when={props.product.variants.length > 1}>
                  <div class="shop-item-variants">
                    <span class="shop-item-label caps">Variant</span>
                    <div
                      class="shop-variant-options"
                      role="group"
                      aria-label="Choose variant"
                    >
                      <For each={props.product.variants}>
                        {(variant) => (
                          <button
                            type="button"
                            class={[
                              "shop-variant-option caps",
                              {
                                "is-selected":
                                  selectedVariant()?.id === variant.id,
                              },
                            ]}
                            aria-pressed={
                              selectedVariant()?.id === variant.id
                                ? "true"
                                : "false"
                            }
                            onClick={() => {
                              setSelectedVariantId(variant.id);
                              setAdded(false);
                            }}
                          >
                            {variant.title}
                          </button>
                        )}
                      </For>
                    </div>
                  </div>
                </Show>

                <Show
                  when={signedIn()}
                  fallback={
                    <a
                      href={loginHref(siteRedirectUrl(itemPath(), currentHostname()), currentHostname())}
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

                <Show when={!signedIn()}>
                  <p class="shop-item-note">
                    Need an account?{" "}
                    <a
                      href={signupHref(siteRedirectUrl(itemPath(), currentHostname()), currentHostname())}
                      class="shop-link"
                    >
                      Create one
                    </a>
                    .
                  </p>
                </Show>

                <Show when={added()}>
                  <p class="shop-item-note">
                    <AppLink to="/cart" class="shop-link">
                      View cart
                    </AppLink>
                  </p>
                </Show>

                <Show when={addError()}>
                  {(message) => (
                    <p class="shop-error" role="alert">
                      {message()}
                    </p>
                  )}
                </Show>
              </Show>
            </div>
          </Show>
        </div>
      </div>
    </div>
  );
}

function ShopItemContent(props: { handle: string }) {
  const result = useQuery(() => shopProductQuery(props.handle));

  return (
    <Show
      when={result.data.configured}
      fallback={
        <div class="shop-notice">
          <h1 class="shop-notice-title">Curated Consumerism item</h1>
          <p>
            The shop backend is not connected yet.
          </p>
          <p>
            Set <code>MEDUSA_BACKEND_URL</code> and{" "}
            <code>MEDUSA_PUBLISHABLE_KEY</code> to connect the Medusa store.
          </p>
        </div>
      }
    >
      <Show when={result.data.error}>
        {(message) => (
          <p class="shop-error shop-error-block" role="alert">
            {message()}
          </p>
        )}
      </Show>
      <Show
        when={result.data.product}
        fallback={
          <div class="empty-panel">
            <p class="noise-kicker caps">404</p>
            <h1>Not found.</h1>
            <p>
              That item is not here.{" "}
              <AppLink to="/things" class="shop-link">
                Back to shop
              </AppLink>
              .
            </p>
          </div>
        }
      >
        {(product) => <ShopItemDetail product={product()} />}
      </Show>
    </Show>
  );
}

export default function ShopItemPage(props: { handle: string }) {
  return (
    <main class="shop-page shop-item-page">
      <AppLink to="/things" class="shop-item-back caps">
        <ArrowLeft /> Back to shop
      </AppLink>
      <Loading fallback={<p class="shop-status">Loading item…</p>}>
        <ShopItemContent handle={props.handle} />
      </Loading>
    </main>
  );
}
