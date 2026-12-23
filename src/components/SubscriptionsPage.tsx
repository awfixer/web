import { For, Show, createMemo, createSignal } from "solid-js";
import { useQuery, useQueryClient } from "@tanstack/solid-query";

import type {
  AccountSubscription,
  AccountSubscriptionCard,
  AccountSubscriptionOverview,
  SubscriptionActionResult,
  SubscriptionPlan,
  SubscriptionTier,
} from "../lib/account-types";
import { formatMoney } from "../lib/money";
import {
  subscriptionOverviewQuery,
} from "../lib/queries";
import {
  cancelSubscription,
  changeSubscriptionFunding,
  changeSubscriptionPlan,
  pauseSubscription,
  resumeSubscription,
  retrySubscriptionPayment,
  subscribeToPlan,
} from "../lib/subscriptions";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import AccountPanel from "./account/AccountPanel";
import AccountTime from "./account/AccountTime";
import accountCss from "../styles/account.css?raw";

type FundingChoice = {
  funding: "store_credit" | "card";
  cardId: string | null;
};

const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  paused: "Paused",
  past_due: "Past due",
  cancelled: "Canceled",
  canceled: "Canceled",
  open: "Retry scheduled",
  retry_scheduled: "Retry scheduled",
  retrying: "Retrying",
  awaiting_manual_resolution: "Needs attention",
  recovered: "Recovered",
};

function statusLabel(value: string): string {
  return STATUS_LABELS[value] ?? value.replaceAll("_", " ");
}

function planForTier(
  overview: AccountSubscriptionOverview,
  tier: SubscriptionTier | null,
): SubscriptionPlan | null {
  if (!tier) return null;
  return overview.plans.find((plan) => plan.tier === tier) ?? null;
}

function creditAccount(
  overview: AccountSubscriptionOverview,
): AccountSubscriptionOverview["storeCreditAccounts"][number] | null {
  // Store credit is only spendable in the currency of the cart/region.
  // Never fall back to another currency's balance.
  return (
    overview.storeCreditAccounts.find(
      (account) => account.currencyCode === overview.currencyCode,
    ) ?? null
  );
}

function defaultCard(
  overview: AccountSubscriptionOverview,
): AccountSubscriptionCard | null {
  return overview.cards.find((card) => card.isDefault) ?? overview.cards[0] ?? null;
}

function cardLabel(card: AccountSubscriptionCard): string {
  const brand =
    card.brand.length > 0
      ? `${card.brand.charAt(0).toUpperCase()}${card.brand.slice(1)}`
      : "Card";
  return card.last4 ? `${brand} ending ${card.last4}` : brand;
}

function fundingLabel(
  overview: AccountSubscriptionOverview,
  subscription: AccountSubscription,
): string {
  if (subscription.funding.type === "store_credit") return "Store credit";
  if (subscription.funding.type === "card") {
    const card = overview.cards.find(
      (entry) => entry.id === subscription.funding.methodId,
    );
    if (card) return cardLabel(card);
    return subscription.funding.methodId ? "Saved card" : "Card";
  }
  return "Not set";
}

function resolvePlanFunding(
  overview: AccountSubscriptionOverview,
  plan: SubscriptionPlan | null,
  choice: FundingChoice | null,
): FundingChoice {
  const account = creditAccount(overview);
  const card = defaultCard(overview);
  const sufficient =
    !!account && plan?.price !== null && plan?.price !== undefined
      ? account.balance >= plan.price
      : false;
  const storeCreditUsable =
    overview.paymentProviders.storeCredit && !!account && sufficient;
  const cardUsable = overview.paymentProviders.card && overview.cards.length > 0;

  if (choice?.funding === "store_credit" && storeCreditUsable) {
    return {
      funding: "store_credit",
      cardId: choice.cardId ?? card?.id ?? null,
    };
  }
  if (choice?.funding === "card" && cardUsable) {
    const picked = overview.cards.find((entry) => entry.id === choice.cardId);
    return { funding: "card", cardId: picked?.id ?? card?.id ?? null };
  }
  if (storeCreditUsable) {
    return { funding: "store_credit", cardId: card?.id ?? null };
  }
  if (cardUsable) {
    return { funding: "card", cardId: card?.id ?? null };
  }
  return {
    funding: "store_credit",
    cardId: card?.id ?? null,
  };
}

function resolveEditFunding(
  overview: AccountSubscriptionOverview,
  subscription: AccountSubscription,
  plan: SubscriptionPlan | null,
  choice: FundingChoice | null,
): FundingChoice {
  const account = creditAccount(overview);
  const fallbackCard = defaultCard(overview);
  if (choice) {
    // For an existing subscription a low store-credit balance is allowed to be
    // selected (the UI warns about the shortfall); renewal time enforces it.
    if (
      choice.funding === "store_credit" &&
      overview.paymentProviders.storeCredit &&
      account
    ) {
      return {
        funding: "store_credit",
        cardId: choice.cardId ?? fallbackCard?.id ?? null,
      };
    }
    if (
      choice.funding === "card" &&
      overview.paymentProviders.card &&
      overview.cards.length > 0
    ) {
      const picked = overview.cards.find((entry) => entry.id === choice.cardId);
      return {
        funding: "card",
        cardId: picked?.id ?? fallbackCard?.id ?? null,
      };
    }
  }
  if (
    subscription.funding.type === "card" &&
    subscription.funding.methodId &&
    overview.cards.some((card) => card.id === subscription.funding.methodId)
  ) {
    return { funding: "card", cardId: subscription.funding.methodId };
  }
  if (subscription.funding.type === "store_credit") {
    return {
      funding: "store_credit",
      cardId: defaultCard(overview)?.id ?? null,
    };
  }
  return resolvePlanFunding(overview, plan, null);
}

function canPurchase(
  overview: AccountSubscriptionOverview,
  plan: SubscriptionPlan,
): boolean {
  if (!plan.available) return false;
  const account = creditAccount(overview);
  const creditOk =
    overview.paymentProviders.storeCredit &&
    !!account &&
    plan.price !== null &&
    account.balance >= plan.price;
  const cardOk =
    overview.paymentProviders.card && overview.cards.length > 0;
  return creditOk || cardOk;
}

function PaymentChoice(props: {
  idPrefix: string;
  overview: AccountSubscriptionOverview;
  plan: SubscriptionPlan | null;
  value: FundingChoice;
  /** When true, store credit is only selectable if it covers the plan price. */
  requireSufficientCredit: boolean;
  disabled: boolean;
  onChange: (next: FundingChoice) => void;
}) {
  const account = () => creditAccount(props.overview);
  const price = () => props.plan?.price ?? null;
  const sufficient = () =>
    !!account() &&
    price() !== null &&
    (account()?.balance ?? 0) >= (price() ?? 0);
  const storeCreditAvailable = () =>
    props.overview.paymentProviders.storeCredit && !!account();
  const storeCreditSelectable = () =>
    storeCreditAvailable() &&
    (!props.requireSufficientCredit || sufficient());
  const cardAvailable = () =>
    props.overview.paymentProviders.card && props.overview.cards.length > 0;

  return (
    <fieldset class="subscription-funding" disabled={props.disabled}>
      <legend class="caps">Payment method</legend>
      <label class="subscription-funding-option">
        <input
          type="radio"
          name={`${props.idPrefix}-funding`}
          value="store_credit"
          checked={props.value.funding === "store_credit"}
          disabled={!storeCreditSelectable()}
          onChange={() =>
            props.onChange({
              funding: "store_credit",
              cardId: props.value.cardId,
            })
          }
        />
        <span class="subscription-funding-copy">
          <span class="subscription-funding-title">Store credit</span>
          <Show
            when={account()}
            fallback={
              <span class="account-muted">
                {props.overview.paymentProviders.storeCredit
                  ? "No store credit account in this currency yet."
                  : "Store credit is not enabled for subscriptions yet."}
              </span>
            }
          >
            {(currentAccount) => (
              <span class="account-muted">
                Balance{" "}
                {formatMoney(
                  currentAccount().balance,
                  currentAccount().currencyCode,
                )}
                <Show when={price() !== null}>
                  {sufficient()
                    ? " — covers this plan."
                    : ` — this plan is ${formatMoney(price() ?? 0, props.overview.currencyCode)}.`}
                </Show>
              </span>
            )}
          </Show>
        </span>
      </label>
      <label class="subscription-funding-option">
        <input
          type="radio"
          name={`${props.idPrefix}-funding`}
          value="card"
          checked={props.value.funding === "card"}
          disabled={!cardAvailable()}
          onChange={() =>
            props.onChange({
              funding: "card",
              cardId: props.value.cardId ?? defaultCard(props.overview)?.id ?? null,
            })
          }
        />
        <span class="subscription-funding-copy">
          <span class="subscription-funding-title">Saved card</span>
          <Show
            when={props.overview.cards.length > 0}
            fallback={
              <span class="account-muted">
                {props.overview.paymentProviders.card
                  ? "No saved cards yet."
                  : "Card payments are not configured yet."}
              </span>
            }
          >
            <span class="account-muted">
              Charged through Stripe on each renewal.
            </span>
          </Show>
        </span>
      </label>
      <Show when={props.value.funding === "card" && props.overview.cards.length > 0}>
        <label class="account-field subscription-card-field">
          <span class="auth-label">Card</span>
          <select
            class="auth-input"
            value={props.value.cardId ?? ""}
            disabled={props.disabled}
            onChange={(event) =>
              props.onChange({
                funding: "card",
                cardId: event.currentTarget.value || null,
              })
            }
          >
            <For each={props.overview.cards}>
              {(card) => <option value={card.id}>{cardLabel(card)}</option>}
            </For>
          </select>
        </label>
      </Show>
      <Show when={!storeCreditAvailable() && !cardAvailable()}>
        <p class="account-muted">
          Add a card in{" "}
          <AppLink to="/dash/shop" class="account-link">
            Shop → Payment methods
          </AppLink>{" "}
          or add store credit to start a subscription.
        </p>
      </Show>
      <Show when={storeCreditAvailable() && !cardAvailable() && props.requireSufficientCredit && !sufficient()}>
        <p class="account-muted">
          Add more store credit to choose this plan, or add a saved card in{" "}
          <AppLink to="/dash/shop" class="account-link">
            Shop → Payment methods
          </AppLink>
          .
        </p>
      </Show>
    </fieldset>
  );
}

export default function SubscriptionsPage(props: { preferredPlan?: string | null }) {
  const overview = useQuery(subscriptionOverviewQuery);
  const queryClient = useQueryClient();
  const [pending, setPending] = createSignal<string | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [notice, setNotice] = createSignal<string | null>(null);
  const [selectedTier, setSelectedTier] = createSignal<SubscriptionTier | null>(null);
  const [planChoice, setPlanChoice] = createSignal<FundingChoice | null>(null);
  const [fundingEditChoice, setFundingEditChoice] = createSignal<FundingChoice | null>(null);
  const [cancelConfirmId, setCancelConfirmId] = createSignal<string | null>(null);

  const data = () => overview.data;
  const current = createMemo(
    () =>
      data()?.subscriptions.find(
        (subscription) => subscription.status !== "cancelled",
      ) ?? null,
  );
  const history = createMemo(() => {
    const activeId = current()?.id ?? null;
    return (data()?.subscriptions ?? []).filter(
      (subscription) => subscription.id !== activeId,
    );
  });
  const plans = createMemo(() => data()?.plans ?? []);
  const canSwitchPlans = () => current() !== null;
  const preferredPlan = () =>
    (props.preferredPlan ?? "").trim().toLowerCase();
  const selectedPlan = createMemo<SubscriptionPlan | null>(() => {
    const list = plans();
    if (!list.length) return null;
    const explicit = selectedTier();
    if (explicit) return list.find((plan) => plan.tier === explicit) ?? null;
    const preferred = list.find(
      (plan) => plan.tier === preferredPlan() && plan.available,
    );
    if (preferred) return preferred;
    const activeTier = current()?.tier ?? null;
    return (
      list.find((plan) => plan.available && plan.tier !== activeTier) ??
      list.find((plan) => plan.available) ??
      list[0] ??
      null
    );
  });
  const selectedIsCurrent = () =>
    current() !== null && selectedPlan()?.tier === current()?.tier;

  async function run(
    label: string,
    action: () => Promise<SubscriptionActionResult>,
    successMessage: string,
  ) {
    if (pending()) return;
    setPending(label);
    setError(null);
    setNotice(null);
    try {
      const result = await action();
      if (!result.ok) {
        setError(result.error);
        // A timed-out checkout can still finish on Medusa; pull the current
        // overview so a late-created subscription is shown immediately.
        await queryClient.invalidateQueries({
          queryKey: subscriptionOverviewQuery().queryKey,
        });
        return;
      }
      queryClient.setQueryData(
        subscriptionOverviewQuery().queryKey,
        result.overview,
      );
      setNotice(successMessage);
      setPlanChoice(null);
      setFundingEditChoice(null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "The subscription request could not be completed.",
      );
      await queryClient.invalidateQueries({
        queryKey: subscriptionOverviewQuery().queryKey,
      });
    } finally {
      setPending(null);
    }
  }

  function subscribeSelected() {
    const overviewData = data();
    const plan = selectedPlan();
    const active = current();
    if (!overviewData || !plan) return;
    const resolved = resolvePlanFunding(overviewData, plan, planChoice());
    const label = active ? "switch" : "subscribe";
    void run(
      `${label}-${plan.tier}`,
      () =>
        active
          ? changeSubscriptionPlan(active.id, {
              plan: plan.tier,
              funding: resolved.funding,
              paymentMethodId:
                resolved.funding === "card" ? resolved.cardId : null,
            })
          : subscribeToPlan({
              plan: plan.tier,
              funding: resolved.funding,
              paymentMethodId:
                resolved.funding === "card" ? resolved.cardId : null,
            }),
      active
        ? `Plan changed to ${plan.title}. Your previous subscription's renewals were canceled.`
        : `You're subscribed to ${plan.title}.`,
    );
  }

  function updateFunding(subscription: AccountSubscription) {
    const overviewData = data();
    if (!overviewData) return;
    const plan = planForTier(overviewData, subscription.tier);
    const resolved = resolveEditFunding(
      overviewData,
      subscription,
      plan,
      fundingEditChoice(),
    );
    void run(
      "funding",
      () =>
        changeSubscriptionFunding(subscription.id, {
          funding: resolved.funding,
          paymentMethodId:
            resolved.funding === "card" ? resolved.cardId : null,
        }),
      "Payment method updated.",
    );
  }

  function cancel(subscription: AccountSubscription) {
    setCancelConfirmId(null);
    void run(
      "cancel",
      () => cancelSubscription(subscription.id),
      "Subscription canceled. It will not renew.",
    );
  }

  return (
    <main class="account-page subscription-page">
      <RouteStyles id="account" css={accountCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">Dashboard</p>
        <h1>Subscriptions</h1>
        <p class="shop-lede">
          Choose a monthly membership and pay with store credit or a saved card.
        </p>
      </header>

      <Show
        when={overview.data}
        fallback={
          <p class="shop-status" role="status">
            {overview.isError
              ? "Subscriptions could not be loaded right now."
              : "Loading subscriptions…"}
          </p>
        }
      >
        {(view) => (
          <Show
            when={view().configured}
            fallback={
              <div class="shop-notice">
                <p class="shop-notice-title">
                  The shop backend is not connected yet.
                </p>
                <p>
                  Subscriptions need the Medusa shop backend before they can be
                  managed here.
                </p>
              </div>
            }
          >
            <Show when={view().error}>
              {(message) => (
                <p class="shop-error shop-error-block" role="alert">
                  {message()}
                </p>
              )}
            </Show>

            <Show when={error()}>
              {(message) => (
                <p class="shop-error shop-error-block" role="alert">
                  {message()}
                </p>
              )}
            </Show>
            <Show when={notice()}>
              {(message) => (
                <p class="account-alert" role="status">
                  {message()}
                </p>
              )}
            </Show>
            <Show when={pending()}>
              <p class="shop-status" role="status">
                Updating your subscription… This can take up to a minute.
              </p>
            </Show>

            <section class="account-band" aria-labelledby="sub-plans-heading">
              <header class="account-band-head">
                <h2 id="sub-plans-heading">Plans</h2>
              </header>
              <p class="account-muted subscription-intro">
                Billing is monthly. Features are added over time. Store credit
                is debited on each renewal; a saved card is charged through
                Stripe on each renewal instead.
              </p>
              <Show
                when={plans().length > 0}
                fallback={
                  <p class="account-muted">
                    No subscription plans are available right now.
                  </p>
                }
              >
                <div class="subscription-grid" role="group" aria-label="Choose a plan">
                  <For each={plans()}>
                    {(plan) => {
                      const isCurrent = () =>
                        canSwitchPlans() && current()?.tier === plan.tier;
                      const isSelected = () =>
                        selectedPlan()?.tier === plan.tier;
                      return (
                        <article
                          class={[
                            "account-panel",
                            "subscription-plan",
                            {
                              "is-current": isCurrent(),
                              "is-selected": isSelected(),
                            },
                          ]}
                          aria-labelledby={`subscription-plan-${plan.tier}`}
                        >
                          <header class="account-panel-head">
                            <h3 id={`subscription-plan-${plan.tier}`}>
                              {plan.title}
                            </h3>
                            <Show when={isCurrent()}>
                              <span class="account-tag caps">Current</span>
                            </Show>
                          </header>
                          <p class="subscription-price">
                            <Show
                              when={plan.price !== null}
                              fallback={<span>—</span>}
                            >
                              {formatMoney(plan.price ?? 0, plan.currencyCode)}
                            </Show>
                            <span class="subscription-price-cadence">
                              / month
                            </span>
                          </p>
                          <Show when={plan.description}>
                            {(description) => (
                              <p class="account-muted">{description()}</p>
                            )}
                          </Show>
                          <Show when={plan.features.length > 0}>
                            <ul class="subscription-features">
                              <For each={plan.features}>
                                {(feature) => <li>{feature}</li>}
                              </For>
                            </ul>
                          </Show>
                          <Show when={!plan.available}>
                            <p class="account-muted">
                              This plan is not available right now.
                            </p>
                          </Show>
                          <div class="dash-actions">
                            <button
                              type="button"
                              class={[
                                "account-button",
                                { "account-button-primary": isSelected() && !isCurrent() },
                              ]}
                              disabled={pending() !== null || !plan.available || isCurrent()}
                              aria-pressed={
                                isSelected() && !isCurrent() ? "true" : "false"
                              }
                              onClick={() => {
                                setSelectedTier(plan.tier);
                                setPlanChoice(null);
                                setNotice(null);
                              }}
                            >
                              {isCurrent()
                                ? "Current plan"
                                : isSelected()
                                  ? "Selected"
                                  : "Choose plan"}
                            </button>
                          </div>
                        </article>
                      );
                    }}
                  </For>
                </div>

                <Show when={selectedPlan()}>
                  {(plan) => (
                    <div class="account-panel account-panel-wide subscription-checkout">
                      <header class="account-panel-head">
                        <h3>
                          {selectedIsCurrent()
                            ? `${plan().title} is your current plan`
                            : canSwitchPlans()
                              ? `Switch to ${plan().title}`
                              : `Start ${plan().title}`}
                        </h3>
                      </header>
                      <p class="account-muted">
                        {formatMoney(
                          plan().price ?? 0,
                          plan().currencyCode,
                        )}{" "}
                        per month
                        <Show when={canSwitchPlans() && !selectedIsCurrent()}>
                          {" "}
                          — the new plan starts now and the current plan stops
                          renewing. No proration.
                        </Show>
                      </p>
                      <Show
                        when={
                          view().paymentProviders.storeCredit ||
                          view().paymentProviders.card
                        }
                        fallback={
                          <p class="shop-error" role="alert">
                            Subscription payments are not configured yet.
                          </p>
                        }
                      >
                        <PaymentChoice
                          idPrefix="plan"
                          overview={view()}
                          plan={plan()}
                          value={resolvePlanFunding(view(), plan(), planChoice())}
                          requireSufficientCredit
                          disabled={pending() !== null || selectedIsCurrent()}
                          onChange={setPlanChoice}
                        />
                      </Show>
                      <Show when={!selectedIsCurrent() && !canPurchase(view(), plan())}>
                        <p class="account-muted">
                          Add store credit covering the plan price or a saved
                          card in{" "}
                          <AppLink to="/dash/shop" class="account-link">
                            Shop → Payment methods
                          </AppLink>{" "}
                          to continue.
                        </p>
                      </Show>
                      <div class="dash-actions">
                        <button
                          type="button"
                          class="account-button account-button-primary"
                          disabled={
                            pending() !== null ||
                            selectedIsCurrent() ||
                            !canPurchase(view(), plan())
                          }
                          onClick={() => subscribeSelected()}
                        >
                          {pending() ===
                          `${canSwitchPlans() ? "switch" : "subscribe"}-${plan().tier}`
                            ? "Working…"
                            : selectedIsCurrent()
                              ? "Current plan"
                              : canSwitchPlans()
                                ? `Switch to ${plan().title}`
                                : `Subscribe to ${plan().title}`}
                        </button>
                      </div>
                    </div>
                  )}
                </Show>
              </Show>
            </section>

            <section class="account-band" aria-labelledby="sub-current-heading">
              <header class="account-band-head">
                <h2 id="sub-current-heading">Current subscription</h2>
              </header>
              <Show
                when={current()}
                fallback={
                  <AccountPanel id="subscription-empty" title="No active plan" wide>
                    <p class="account-muted">
                      You do not have an active subscription. Choose a plan
                      above to get started.
                    </p>
                    <Show when={history().length > 0}>
                      <p class="account-muted">
                        Canceled subscriptions are listed below.
                      </p>
                    </Show>
                  </AccountPanel>
                }
              >
                {(subscription) => (
                  <AccountPanel
                    id="subscription-current"
                    title={subscription().productTitle}
                    wide
                    badge={
                      <span class="account-panel-badges">
                        <span class="account-tag caps">
                          {statusLabel(subscription().status)}
                        </span>
                      </span>
                    }
                  >
                    <dl class="subscription-summary">
                      <div>
                        <dt class="caps">Plan</dt>
                        <dd>
                          {subscription().productTitle}
                          <Show when={subscription().variantTitle}>
                            {(variant) => <> / {variant()}</>}
                          </Show>
                        </dd>
                      </div>
                      <div>
                        <dt class="caps">Reference</dt>
                        <dd>{subscription().reference}</dd>
                      </div>
                      <div>
                        <dt class="caps">Price</dt>
                        <dd>
                          <Show
                            when={subscription().price !== null}
                            fallback="—"
                          >
                            {formatMoney(
                              subscription().price ?? 0,
                              subscription().currencyCode ?? view().currencyCode,
                            )}
                            {" / month"}
                          </Show>
                        </dd>
                      </div>
                      <div>
                        <dt class="caps">Payment method</dt>
                        <dd>{fundingLabel(view(), subscription())}</dd>
                      </div>
                      <div>
                        <dt class="caps">Next renewal</dt>
                        <dd>
                          <Show
                            when={subscription().nextRenewalAt}
                            fallback="No renewal scheduled"
                          >
                            <AccountTime value={subscription().nextRenewalAt} />
                          </Show>
                        </dd>
                      </div>
                      <Show when={subscription().scheduledPlan}>
                        {(scheduled) => (
                          <div>
                            <dt class="caps">Scheduled change</dt>
                            <dd>
                              {scheduled().title ?? "Plan change"} on{" "}
                              <AccountTime value={scheduled().effectiveAt} />
                            </dd>
                          </div>
                        )}
                      </Show>
                    </dl>

                    <Show when={subscription().paymentRecovery}>
                      {(recovery) => (
                        <div class="subscription-recovery" role="alert">
                          <p class="subscription-recovery-title">
                            Payment needs attention
                          </p>
                          <p class="account-muted">
                            {recovery().lastErrorMessage ??
                              "The last renewal payment did not go through."}
                            <Show when={recovery().attemptCount > 0}>
                              {` Attempt ${recovery().attemptCount} of ${recovery().maxAttempts}.`}
                            </Show>
                            <Show when={recovery().nextRetryAt}>
                              {" "}
                              Next scheduled retry{" "}
                              <AccountTime value={recovery().nextRetryAt} />.
                            </Show>
                          </p>
                          <Show when={recovery().retryEligible}>
                            <button
                              type="button"
                              class="account-button account-button-primary"
                              disabled={pending() !== null}
                              onClick={() =>
                                void run(
                                  "retry",
                                  () => retrySubscriptionPayment(subscription().id),
                                  "Payment retry attempted.",
                                )
                              }
                            >
                              {pending() === "retry"
                                ? "Retrying…"
                                : "Retry payment"}
                            </button>
                          </Show>
                        </div>
                      )}
                    </Show>

                    <div class="dash-actions subscription-actions">
                      <Show
                        when={subscription().status === "paused"}
                        fallback={
                          <Show when={subscription().status === "active"}>
                            <button
                              type="button"
                              class="account-button"
                              disabled={pending() !== null}
                              onClick={() =>
                                void run(
                                  "pause",
                                  () => pauseSubscription(subscription().id),
                                  "Subscription paused.",
                                )
                              }
                            >
                              {pending() === "pause" ? "Pausing…" : "Pause renewal"}
                            </button>
                          </Show>
                        }
                      >
                        <button
                          type="button"
                          class="account-button"
                          disabled={pending() !== null}
                          onClick={() =>
                            void run(
                              "resume",
                              () => resumeSubscription(subscription().id),
                              "Subscription resumed.",
                            )
                          }
                        >
                          {pending() === "resume" ? "Resuming…" : "Resume renewal"}
                        </button>
                      </Show>

                      <Show
                        when={cancelConfirmId() === subscription().id}
                        fallback={
                          <button
                            type="button"
                            class="account-button account-button-danger"
                            disabled={pending() !== null}
                            onClick={() =>
                              setCancelConfirmId(subscription().id)
                            }
                          >
                            Cancel renewal
                          </button>
                        }
                      >
                        <div
                          class="subscription-confirm"
                          role="group"
                          aria-label="Confirm cancellation"
                        >
                          <p class="account-muted">
                            Cancel future renewals for this plan?
                          </p>
                          <div class="dash-actions">
                            <button
                              type="button"
                              class="account-button account-button-danger"
                              disabled={pending() !== null}
                              onClick={() => cancel(subscription())}
                            >
                              {pending() === "cancel"
                                ? "Canceling…"
                                : "Confirm cancel"}
                            </button>
                            <button
                              type="button"
                              class="account-button"
                              disabled={pending() !== null}
                              onClick={() => setCancelConfirmId(null)}
                            >
                              Keep plan
                            </button>
                          </div>
                        </div>
                      </Show>
                    </div>

                    <details class="account-disclosure subscription-funding-disclosure">
                      <summary class="account-disclosure-summary">
                        Change payment method
                      </summary>
                      <div class="subscription-funding-body">
                        <PaymentChoice
                          idPrefix="current"
                          overview={view()}
                          plan={planForTier(view(), subscription().tier)}
                          value={resolveEditFunding(
                            view(),
                            subscription(),
                            planForTier(view(), subscription().tier),
                            fundingEditChoice(),
                          )}
                          requireSufficientCredit={false}
                          disabled={pending() !== null}
                          onChange={setFundingEditChoice}
                        />
                        <div class="dash-actions">
                          <button
                            type="button"
                            class="account-button"
                            disabled={
                              pending() !== null ||
                              !(
                                resolveEditFunding(
                                  view(),
                                  subscription(),
                                  planForTier(view(), subscription().tier),
                                  fundingEditChoice(),
                                ).funding !== subscription().funding.type ||
                                (resolveEditFunding(
                                  view(),
                                  subscription(),
                                  planForTier(view(), subscription().tier),
                                  fundingEditChoice(),
                                ).funding === "card" &&
                                  resolveEditFunding(
                                    view(),
                                    subscription(),
                                    planForTier(view(), subscription().tier),
                                    fundingEditChoice(),
                                  ).cardId !== subscription().funding.methodId)
                              )
                            }
                            onClick={() => updateFunding(subscription())}
                          >
                            {pending() === "funding"
                              ? "Saving…"
                              : "Use this payment method"}
                          </button>
                        </div>
                        <Show
                          when={
                            subscription().funding.type === "store_credit" &&
                            (creditAccount(view())?.balance ?? 0) <
                              (subscription().price ?? 0)
                          }
                        >
                          <p class="account-muted">
                            Your store credit balance is below the next
                            renewal price. Top up or switch to a saved card
                            before the renewal date.
                          </p>
                        </Show>
                      </div>
                    </details>
                  </AccountPanel>
                )}
              </Show>
            </section>

            <Show when={history().length > 0}>
              <section class="account-band" aria-labelledby="sub-history-heading">
                <header class="account-band-head">
                  <h2 id="sub-history-heading">Subscription history</h2>
                </header>
                <AccountPanel id="subscription-history" title="Past plans" wide>
                  <ul class="account-list">
                    <For each={history()}>
                      {(subscription) => (
                        <li class="account-list-row">
                          <div class="account-list-copy">
                            <span class="account-list-title">
                              {subscription.productTitle}
                            </span>
                            <span class="account-muted account-list-meta">
                              {subscription.reference}
                              <Show when={subscription.price !== null}>
                                {" / "}
                                {formatMoney(
                                  subscription.price ?? 0,
                                  subscription.currencyCode ??
                                    view().currencyCode,
                                )}
                                {" / month"}
                              </Show>
                            </span>
                            <span class="account-muted account-list-meta">
                              <Show
                                when={subscription.cancelEffectiveAt}
                                fallback={
                                  <>
                                    Started{" "}
                                    <AccountTime
                                      value={subscription.startedAt}
                                    />
                                  </>
                                }
                              >
                                {(effective) => (
                                  <>
                                    Access through{" "}
                                    <AccountTime value={effective()} />
                                  </>
                                )}
                              </Show>
                            </span>
                          </div>
                          <span class="account-tag caps">
                            {statusLabel(subscription.status)}
                          </span>
                        </li>
                      )}
                    </For>
                  </ul>
                </AccountPanel>
              </section>
            </Show>
          </Show>
        )}
      </Show>
    </main>
  );
}
