import { For, Show } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import type { AccountOrder, AccountOrderItem } from "../../lib/account-types";
import { formatMoney } from "../../lib/money";
import { accountOrdersQuery } from "../../lib/queries";
import AppLink from "../AppLink";
import AccountPanel from "./AccountPanel";
import AccountTime from "./AccountTime";

const PAYMENT_LABELS: Record<string, string> = {
  not_paid: "Unpaid",
  awaiting: "Awaiting payment",
  captured: "Paid",
  partially_captured: "Partially paid",
  refunded: "Refunded",
  partially_refunded: "Partially refunded",
  canceled: "Payment canceled",
};

const FULFILLMENT_LABELS: Record<string, string> = {
  not_fulfilled: "Unfulfilled",
  partially_fulfilled: "Partially fulfilled",
  fulfilled: "Fulfilled",
  partially_shipped: "Partially shipped",
  shipped: "Shipped",
  partially_returned: "Partially returned",
  returned: "Returned",
  canceled: "Fulfillment canceled",
};

const ORDER_STATUS_LABELS: Record<string, string> = {
  canceled: "Canceled",
  archived: "Archived",
};

function statusTags(order: AccountOrder): string[] {
  const tags: string[] = [];
  if (order.paymentStatus) {
    tags.push(
      PAYMENT_LABELS[order.paymentStatus] ??
        order.paymentStatus.replaceAll("_", " "),
    );
  }
  if (order.fulfillmentStatus) {
    tags.push(
      FULFILLMENT_LABELS[order.fulfillmentStatus] ??
        order.fulfillmentStatus.replaceAll("_", " "),
    );
  }
  const orderStatus = ORDER_STATUS_LABELS[order.status];
  if (orderStatus) tags.push(orderStatus);
  return tags;
}

function itemLabel(item: AccountOrderItem): string {
  const variant = item.variantTitle ? ` — ${item.variantTitle}` : "";
  return `${item.title}${variant}`;
}

function OrderRow(props: { order: AccountOrder }) {
  const totals = () => {
    const order = props.order;
    const rows: Array<{ label: string; value: number }> = [
      { label: "Subtotal", value: order.subtotal },
    ];
    if (order.shippingTotal !== 0) {
      rows.push({ label: "Shipping", value: order.shippingTotal });
    }
    if (order.taxTotal !== 0) {
      rows.push({ label: "Tax", value: order.taxTotal });
    }
    if (order.discountTotal !== 0) {
      rows.push({ label: "Discount", value: -Math.abs(order.discountTotal) });
    }
    return rows;
  };

  return (
    <li class="account-order-item">
      <details class="account-order">
        <summary class="account-order-summary">
          <span class="account-order-id">
            {props.order.displayId ? `Order #${props.order.displayId}` : "Order"}
          </span>
          <span class="account-order-meta">
            <AccountTime value={props.order.createdAt} /> /{" "}
            {props.order.itemCount}{" "}
            {props.order.itemCount === 1 ? "item" : "items"}
          </span>
          <span class="account-order-total">
            {formatMoney(props.order.total, props.order.currencyCode)}
          </span>
        </summary>
        <div class="account-order-body">
          <Show when={statusTags(props.order).length > 0}>
            <ul class="account-tags" aria-label="Order status">
              <For each={statusTags(props.order)}>
                {(tag) => <li class="account-tag caps">{tag}</li>}
              </For>
            </ul>
          </Show>
          <ul class="account-order-items">
            <For each={props.order.items}>
              {(item) => (
                <li class="account-order-line">
                  <span class="account-order-line-title">
                    {itemLabel(item)}
                  </span>
                  <span class="account-order-line-meta">
                    × {item.quantity} /{" "}
                    {formatMoney(item.total, props.order.currencyCode)}
                  </span>
                </li>
              )}
            </For>
          </ul>
          <dl class="account-order-totals">
            <For each={totals()}>
              {(row) => (
                <div class="account-order-total-row">
                  <dt>{row.label}</dt>
                  <dd>
                    {formatMoney(row.value, props.order.currencyCode)}
                  </dd>
                </div>
              )}
            </For>
            <div class="account-order-total-row is-total">
              <dt>Total</dt>
              <dd>{formatMoney(props.order.total, props.order.currencyCode)}</dd>
            </div>
          </dl>
        </div>
      </details>
    </li>
  );
}

export default function OrdersPanel() {
  const orders = useQuery(accountOrdersQuery);
  const loadingMessage = () =>
    orders.isError
      ? "Your orders could not be loaded right now."
      : "Loading orders…";

  return (
    <AccountPanel id="account-orders" title="Orders">
      <Show
        when={orders.data}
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
                when={view().orders.length > 0}
                fallback={
                  <div class="account-empty">
                    <p class="account-muted">No orders yet.</p>
                    <AppLink to="/things" class="account-link">
                      Browse the shop
                    </AppLink>
                  </div>
                }
              >
                <ol class="account-orders">
                  <For each={view().orders}>
                    {(order) => <OrderRow order={order} />}
                  </For>
                </ol>
                <Show when={view().count > view().orders.length}>
                  <p class="account-muted">
                    Showing the latest {view().orders.length} of {view().count}{" "}
                    orders.
                  </p>
                </Show>
              </Show>
            </Show>
          </Show>
        )}
      </Show>
    </AccountPanel>
  );
}
