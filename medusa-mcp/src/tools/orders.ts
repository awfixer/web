import { z } from "zod";
import {
  addressSchema,
  CREATE,
  dateFilter,
  defined,
  DESTRUCTIVE,
  FULFILLMENT_STATUSES,
  limitSchema,
  metadataSchema,
  money,
  offsetSchema,
  ORDER_LIST_FIELDS,
  PAYMENT_STATUSES,
  RO,
  round2,
  summarizeOrder,
  UPDATE,
  type ToolContext,
} from "./helpers.js";

const sum = (xs: any[] | undefined) => round2((xs ?? []).reduce((total, item) => total + Number(item.amount ?? 0), 0));

function shapePayment(payment: any) {
  const captured = sum(payment.captures);
  const refunded = sum(payment.refunds);
  return {
    id: payment.id,
    provider: payment.provider_id,
    amount: payment.amount,
    currency: payment.currency_code,
    captured,
    refunded,
    refundable: round2(captured - refunded),
    captured_at: payment.captured_at ?? undefined,
    canceled_at: payment.canceled_at ?? undefined,
    refunds: (payment.refunds ?? []).map((refund: any) => ({
      amount: refund.amount,
      note: refund.note ?? undefined,
      reason: refund.refund_reason?.label,
      created_at: refund.created_at,
    })),
  };
}

/** Full order detail – shared by get_order. */
export async function loadOrderDetail(ctx: ToolContext, ref: string) {
  const { medusa, resolveOrderId } = ctx;
  const id = await resolveOrderId(ref);
  // Prefix fields with + or *: a single plain field would make Medusa drop its defaults
  // (display_id, totals, email, currency_code…).
  const [res, returns] = await Promise.all([
    medusa.get(`/admin/orders/${id}`, {
      fields:
        "+summary,+email,+currency_code,+metadata,*items,*items.detail,*items.adjustments,*shipping_address,*billing_address," +
        "*customer,*shipping_methods,*fulfillments,*fulfillments.items,*fulfillments.labels,*payment_collections," +
        "*payment_collections.payments,*payment_collections.payments.captures,*payment_collections.payments.refunds",
    }),
    medusa
      .get("/admin/returns", { order_id: id, fields: "id,status,created_at,received_at,canceled_at,*items", limit: 50 })
      .then((result) => (result.returns ?? []) as any[])
      .catch(() => undefined),
  ]);
  const order = res.order;
  const discounts: Record<string, number> = {};
  for (const item of order.items ?? []) {
    for (const adjustment of item.adjustments ?? []) {
      if (adjustment.code) {
        discounts[adjustment.code] = round2((discounts[adjustment.code] ?? 0) + Number(adjustment.amount ?? 0));
      }
    }
  }
  const shapeAddress = (address: any) =>
    address && {
      name: [address.first_name, address.last_name].filter(Boolean).join(" ") || undefined,
      company: address.company,
      address_1: address.address_1,
      address_2: address.address_2,
      city: address.city,
      postal_code: address.postal_code,
      province: address.province,
      country_code: address.country_code,
      phone: address.phone,
    };
  return {
    ...summarizeOrder(order),
    customer_id: order.customer_id ?? order.customer?.id,
    subtotal: order.subtotal,
    shipping_total: order.shipping_total,
    tax_total: order.tax_total,
    discount_total: order.discount_total,
    discount_codes: Object.keys(discounts).length ? discounts : undefined,
    paid_total: order.summary?.paid_total,
    refunded_total: order.summary?.refunded_total,
    outstanding: order.summary?.pending_difference || undefined,
    items: (order.items ?? []).map((item: any) => ({
      id: item.id,
      title: item.product_title ?? item.title,
      variant: item.variant_title,
      sku: item.variant_sku,
      variant_id: item.variant_id,
      quantity: item.quantity,
      unit_price: item.unit_price,
      total: item.total,
      fulfilled: item.detail?.fulfilled_quantity,
      shipped: item.detail?.shipped_quantity,
      returned: item.detail?.return_received_quantity || undefined,
    })),
    shipping_address: shapeAddress(order.shipping_address),
    billing_address: shapeAddress(order.billing_address),
    shipping_methods: (order.shipping_methods ?? []).map((method: any) => ({
      name: method.name,
      amount: method.amount,
    })),
    fulfillments: (order.fulfillments ?? []).map((fulfillment: any) => ({
      id: fulfillment.id,
      location_id: fulfillment.location_id,
      created_at: fulfillment.created_at,
      shipped_at: fulfillment.shipped_at,
      delivered_at: fulfillment.delivered_at,
      canceled_at: fulfillment.canceled_at,
      items: (fulfillment.items ?? []).map((item: any) => ({
        line_item_id: item.line_item_id,
        quantity: item.quantity,
        title: item.title,
      })),
      tracking: (fulfillment.labels ?? []).map((label: any) => ({
        number: label.tracking_number,
        url: label.tracking_url,
      })),
    })),
    payments: (order.payment_collections ?? []).map((collection: any) => ({
      id: collection.id,
      status: collection.status,
      amount: collection.amount,
      captured: collection.captured_amount,
      refunded: collection.refunded_amount,
      payments: collection.payments ? collection.payments.map(shapePayment) : undefined,
    })),
    returns: returns?.map((ret: any) => ({
      id: ret.id,
      status: ret.status,
      created_at: ret.created_at,
      received_at: ret.received_at ?? undefined,
      canceled_at: ret.canceled_at ?? undefined,
      items: (ret.items ?? []).map((item: any) => ({
        line_item_id: item.item_id,
        quantity: item.quantity,
        received: item.received_quantity,
      })),
    })),
    metadata: order.metadata,
  };
}

export function registerOrderTools(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm, resolveOrderId, resolveLocationId } = ctx;

  async function loadPayments(orderId: string) {
    const order = (
      await medusa.get(`/admin/orders/${orderId}`, {
        fields:
          "+currency_code,+summary,*payment_collections,*payment_collections.payments," +
          "*payment_collections.payments.captures,*payment_collections.payments.refunds",
      })
    ).order;
    const collections: any[] = order.payment_collections ?? [];
    const payments = collections.flatMap((collection) => (collection.payments ?? []).map(shapePayment));
    return { order, collections, payments };
  }

  async function loadFulfillments(orderId: string) {
    const order = (await medusa.get(`/admin/orders/${orderId}`, { fields: "id,*fulfillments,*fulfillments.items" })).order;
    return (order.fulfillments ?? []) as any[];
  }

  /** Write responses omit the status, so read it back. */
  async function fulfillmentStatus(orderId: string): Promise<string | undefined> {
    return (await medusa.get(`/admin/orders/${orderId}`, { fields: "id,fulfillment_status" })).order?.fulfillment_status;
  }

  function pickFulfillment(all: any[], id: string | undefined, candidates: any[], what: string) {
    if (id) {
      const found = all.find((item) => item.id === id);
      if (!found) throw new Error(`Fulfillment ${id} not found on this order.`);
      return found;
    }
    if (candidates.length === 1) return candidates[0];
    throw new Error(
      candidates.length === 0
        ? `The order has no fulfillment that can be ${what}.`
        : `Multiple fulfillments can be ${what}, specify fulfillment_id: ${candidates.map((item) => item.id).join(", ")}`,
    );
  }

  // ===== Read =====
  tool(
    "list_orders",
    {
      title: "List orders",
      description:
        "Lists orders, newest first. Filters: full-text, date range (YYYY-MM-DD in the configured timezone), customer, order/payment/fulfillment status.",
      inputSchema: {
        q: z.string().optional().describe("Full-text search – order number, email, name…"),
        created_from: z.string().optional().describe("From date, e.g. 2026-09-01"),
        created_to: z.string().optional().describe("To date (inclusive), e.g. 2026-09-30"),
        customer_id: z.string().optional(),
        status: z
          .array(z.enum(["pending", "completed", "draft", "archived", "canceled", "requires_action"]))
          .optional()
          .describe("Order status"),
        payment_status: z.array(z.enum(PAYMENT_STATUSES)).optional(),
        fulfillment_status: z
          .array(z.enum(FULFILLMENT_STATUSES))
          .optional()
          .describe("E.g. ['not_fulfilled'] = waiting to be fulfilled"),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) => {
      const query: Record<string, any> = {
        fields: ORDER_LIST_FIELDS,
        order: "-created_at",
        q: args.q,
        customer_id: args.customer_id,
        status: args.status,
        created_at: dateFilter(args.created_from, args.created_to, cfg.timezone),
      };
      // payment/fulfillment status are not API filters -> filter client-side.
      if (args.payment_status?.length || args.fulfillment_status?.length) {
        const all = await medusa.listAll("/admin/orders", "orders", query, 3000);
        const filtered = all.items.filter(
          (order: any) =>
            (!args.payment_status?.length || args.payment_status.includes(order.payment_status)) &&
            (!args.fulfillment_status?.length || args.fulfillment_status.includes(order.fulfillment_status)),
        );
        return {
          count: filtered.length,
          offset: args.offset,
          scanned: all.items.length,
          scan_truncated: all.truncated || undefined,
          orders: filtered.slice(args.offset, args.offset + args.limit).map(summarizeOrder),
        };
      }
      const res = await medusa.get("/admin/orders", { ...query, limit: args.limit, offset: args.offset });
      return { count: res.count, offset: res.offset, orders: (res.orders ?? []).map(summarizeOrder) };
    },
  );

  tool(
    "get_order",
    {
      title: "Get order",
      description:
        "Full order detail – line items, addresses, payments (with captures and refunds), fulfillments, tracking numbers and returns. " +
        "Accepts an order ID (order_…) or the order number.",
      inputSchema: { order: z.string().describe("Order ID (order_…) or order number, e.g. 1042") },
      annotations: RO,
    },
    async (args) => loadOrderDetail(ctx, args.order),
  );

  if (cfg.readOnly) return;

  // ===== Fulfillment =====
  tool(
    "create_fulfillment",
    {
      title: "Create fulfillment",
      description:
        "Creates a fulfillment for an order. Without 'items' it fulfills all remaining unfulfilled quantities. " +
        "Without 'location_id' it uses the only stock location, if there is exactly one.",
      inputSchema: {
        order: z.string().describe("Order ID or order number"),
        location_id: z.string().optional().describe("Stock location to ship from"),
        items: z
          .array(z.object({ line_item_id: z.string(), quantity: z.number().int().positive() }))
          .optional()
          .describe("Specific line items; defaults to everything remaining"),
        notify_customer: z.boolean().default(true),
      },
      annotations: CREATE,
    },
    async (args) => {
      const id = await resolveOrderId(args.order);
      let items = args.items?.map((item) => ({ id: item.line_item_id, quantity: item.quantity }));
      if (!items) {
        const order = (await medusa.get(`/admin/orders/${id}`, { fields: "id,*items,*items.detail" })).order;
        const remaining = (order.items ?? [])
          .map((item: any) => ({
            id: item.id,
            quantity: Number(item.quantity ?? 0) - Number(item.detail?.fulfilled_quantity ?? 0),
          }))
          .filter((item: any) => item.quantity > 0);
        if (!remaining.length) throw new Error("The order has no unfulfilled items.");
        items = remaining;
      }
      const locationId = await resolveLocationId(args.location_id);
      await medusa.post(`/admin/orders/${id}/fulfillments`, {
        items,
        location_id: locationId,
        no_notification: !args.notify_customer,
        metadata: {},
      });
      return {
        ok: true,
        order_id: id,
        fulfillment_status: await fulfillmentStatus(id),
        fulfilled_items: items,
        location_id: locationId,
      };
    },
  );

  tool(
    "create_shipment",
    {
      title: "Mark as shipped",
      description:
        "Marks a fulfillment as shipped and attaches a tracking number. Without 'fulfillment_id' it uses the only unshipped fulfillment.",
      inputSchema: {
        order: z.string().describe("Order ID or order number"),
        fulfillment_id: z.string().optional(),
        tracking_number: z.string().optional(),
        tracking_url: z.string().optional(),
        notify_customer: z.boolean().default(true),
      },
      annotations: CREATE,
    },
    async (args) => {
      const id = await resolveOrderId(args.order);
      const all = await loadFulfillments(id);
      const open = all.filter((fulfillment) => !fulfillment.shipped_at && !fulfillment.canceled_at);
      if (!args.fulfillment_id && !open.length) {
        throw new Error("The order has no unshipped fulfillment – call create_fulfillment first.");
      }
      const fulfillment = pickFulfillment(all, args.fulfillment_id, open, "shipped");
      const body: any = {
        items: (fulfillment.items ?? []).map((item: any) => ({ id: item.line_item_id, quantity: item.quantity })),
        no_notification: !args.notify_customer,
        metadata: {},
      };
      if (args.tracking_number || args.tracking_url) {
        body.labels = [
          {
            tracking_number: args.tracking_number ?? "",
            tracking_url: args.tracking_url ?? "",
            label_url: "",
          },
        ];
      }
      await medusa.post(`/admin/orders/${id}/fulfillments/${fulfillment.id}/shipments`, body);
      return { ok: true, order_id: id, fulfillment_id: fulfillment.id, fulfillment_status: await fulfillmentStatus(id) };
    },
  );

  tool(
    "mark_delivered",
    {
      title: "Mark as delivered",
      description:
        "Marks a fulfillment as delivered. Without 'fulfillment_id' it uses the only fulfillment that is not delivered yet.",
      inputSchema: {
        order: z.string().describe("Order ID or order number"),
        fulfillment_id: z.string().optional(),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const id = await resolveOrderId(args.order);
      const all = await loadFulfillments(id);
      const fulfillment = pickFulfillment(
        all,
        args.fulfillment_id,
        all.filter((item) => !item.delivered_at && !item.canceled_at),
        "marked as delivered",
      );
      await medusa.post(`/admin/orders/${id}/fulfillments/${fulfillment.id}/mark-as-delivered`, {});
      return { ok: true, order_id: id, fulfillment_id: fulfillment.id, fulfillment_status: await fulfillmentStatus(id) };
    },
  );

  // ===== Order lifecycle =====
  tool(
    "complete_order",
    {
      title: "Complete order",
      description: "Marks the order as completed.",
      inputSchema: { order: z.string().describe("Order ID or order number") },
      annotations: UPDATE,
    },
    async (args) => {
      const id = await resolveOrderId(args.order);
      const res = await medusa.post(`/admin/orders/${id}/complete`, {});
      return { ok: true, order_id: id, status: res.order?.status };
    },
  );

  tool(
    "cancel_order",
    {
      title: "Cancel order",
      description:
        "CANCELS the order. Irreversible – get explicit confirmation from the user before calling. The order must not have active fulfillments.",
      inputSchema: { order: z.string().describe("Order ID or order number") },
      annotations: { ...DESTRUCTIVE, idempotentHint: true },
    },
    async (args, extra) => {
      const id = await resolveOrderId(args.order);
      const order = (
        await medusa.get(`/admin/orders/${id}`, { fields: "id,display_id,email,total,currency_code,status" })
      ).order;
      await confirm(
        extra,
        `Cancel order #${order.display_id} (${order.email}, ${money(order.total, order.currency_code)})? This cannot be undone.`,
      );
      const res = await medusa.post(`/admin/orders/${id}/cancel`);
      return { ok: true, order_id: id, status: res.order?.status, payment_status: res.order?.payment_status };
    },
  );

  tool(
    "update_order",
    {
      title: "Update order",
      description:
        "Changes the order's email, shipping or billing address, or metadata (e.g. an internal note). Send only what should change; " +
        "an address replaces the whole previous address.",
      inputSchema: {
        order: z.string().describe("Order ID or order number"),
        email: z.string().optional(),
        shipping_address: addressSchema.optional(),
        billing_address: addressSchema.optional(),
        metadata: metadataSchema,
      },
      annotations: UPDATE,
    },
    async ({ order, ...fields }) => {
      const id = await resolveOrderId(order);
      const body = defined(fields);
      if (!Object.keys(body).length) throw new Error("Nothing to update.");
      const fieldList = "id,display_id,email,+metadata,*shipping_address,*billing_address";
      const before = (await medusa.get(`/admin/orders/${id}`, { fields: fieldList })).order;
      await medusa.post(`/admin/orders/${id}`, body);
      const after = (await medusa.get(`/admin/orders/${id}`, { fields: fieldList })).order;
      const pick = (o: any) => Object.fromEntries(Object.keys(body).map((key) => [key, o[key]]));
      return { ok: true, order_id: id, before: pick(before), after: pick(after) };
    },
  );

  // ===== Payments =====
  tool(
    "mark_order_paid",
    {
      title: "Mark order as paid",
      description:
        "Records a manual payment (e.g. a received bank transfer or cash on delivery) for the order's unpaid payment collection. " +
        "Orders without one (e.g. converted draft orders) get a payment collection for the outstanding amount first. " +
        "Asks for confirmation: this moves money.",
      inputSchema: { order: z.string().describe("Order ID or order number") },
      annotations: DESTRUCTIVE,
    },
    async (args, extra) => {
      const id = await resolveOrderId(args.order);
      const { order, collections } = await loadPayments(id);
      let unpaid = collections.filter((collection) =>
        ["not_paid", "awaiting", "partially_authorized"].includes(collection.status),
      );
      if (unpaid.length > 1) {
        throw new Error(`Multiple unpaid payment collections: ${unpaid.map((collection) => collection.id).join(", ")}`);
      }
      let created = false;
      if (!unpaid.length) {
        const outstanding = Number(order.summary?.pending_difference ?? 0);
        if (outstanding <= 0) {
          throw new Error(
            `Nothing to pay – no unpaid payment collection and no outstanding amount (statuses: ${collections.map((collection) => collection.status).join(", ") || "none"}).`,
          );
        }
      }
      // Like capture/refund: this moves money, so it asks first.
      await confirm(extra, `Mark order ${args.order} as paid${!unpaid.length ? ` (creates a payment collection for the outstanding amount)` : ""}?`);
      if (!unpaid.length) {
        const outstanding = Number(order.summary?.pending_difference ?? 0);
        const collection = (await medusa.post("/admin/payment-collections", { order_id: id, amount: outstanding }))
          .payment_collection;
        unpaid = [collection];
        created = true;
      }
      await medusa.post(`/admin/payment-collections/${unpaid[0].id}/mark-as-paid`, { order_id: id });
      const after = (await medusa.get(`/admin/orders/${id}`, { fields: "id,payment_status" })).order;
      return {
        ok: true,
        order_id: id,
        payment_collection_id: unpaid[0].id,
        payment_collection_created: created || undefined,
        payment_status: after.payment_status,
      };
    },
  );

  tool(
    "capture_payment",
    {
      title: "Capture payment",
      description:
        "Captures an authorized payment (charges the customer). Without 'amount' captures the full remaining amount. " +
        "Without 'payment_id' uses the only payment that is not fully captured.",
      inputSchema: {
        order: z.string().describe("Order ID or order number"),
        payment_id: z.string().optional(),
        amount: z.number().positive().optional().describe("Major units; defaults to the full remaining amount"),
      },
      annotations: DESTRUCTIVE,
    },
    async (args, extra) => {
      const id = await resolveOrderId(args.order);
      const { payments } = await loadPayments(id);
      const open = payments.filter((payment) => !payment.canceled_at && payment.captured < Number(payment.amount ?? 0));
      const payment = args.payment_id
        ? payments.find((item) => item.id === args.payment_id)
        : open.length === 1
          ? open[0]
          : undefined;
      if (!payment) {
        throw new Error(
          args.payment_id
            ? `Payment ${args.payment_id} not found on this order.`
            : open.length === 0
              ? "The order has no payment waiting for capture."
              : `Multiple payments can be captured, specify payment_id: ${open.map((item) => item.id).join(", ")}`,
        );
      }
      await confirm(
        extra,
        `Capture ${money(args.amount ?? Number(payment.amount) - payment.captured, payment.currency)} from the customer for order ${args.order}?`,
      );
      await medusa.post(`/admin/payments/${payment.id}/capture`, defined({ amount: args.amount }));
      const after = (await loadPayments(id)).payments.find((item) => item.id === payment.id);
      return { ok: true, order_id: id, payment: after };
    },
  );

  tool(
    "refund_payment",
    {
      title: "Refund payment",
      description:
        "REFUNDS money to the customer through the payment provider. Irreversible – confirm the amount with the user before calling. " +
        "Without 'payment_id' uses the only captured payment that can cover the amount. Refund reasons are listed by get_store_info.",
      inputSchema: {
        order: z.string().describe("Order ID or order number"),
        amount: z.number().positive().describe("Major units, e.g. 249.50"),
        payment_id: z.string().optional(),
        refund_reason_id: z.string().optional(),
        note: z.string().optional(),
      },
      annotations: DESTRUCTIVE,
    },
    async (args, extra) => {
      const id = await resolveOrderId(args.order);
      const { payments } = await loadPayments(id);
      const fits = payments.filter((payment) => payment.refundable >= args.amount);
      const payment = args.payment_id
        ? payments.find((item) => item.id === args.payment_id)
        : fits.length === 1
          ? fits[0]
          : undefined;
      if (!payment) {
        throw new Error(
          args.payment_id
            ? `Payment ${args.payment_id} not found on this order.`
            : fits.length === 0
              ? `No payment has ${args.amount} left to refund (refundable: ${payments.map((item) => `${item.id} ${item.refundable}`).join(", ") || "none"}).`
              : `Multiple payments can cover the refund, specify payment_id: ${fits.map((item) => item.id).join(", ")}`,
        );
      }
      if (args.amount > payment.refundable) {
        throw new Error(`Payment ${payment.id} has only ${payment.refundable} left to refund.`);
      }
      await confirm(
        extra,
        `Refund ${money(args.amount, payment.currency)} to the customer of order ${args.order} via ${payment.provider}?${args.note ? ` Note: ${args.note}` : ""}`,
      );
      await medusa.post(
        `/admin/payments/${payment.id}/refund`,
        defined({ amount: args.amount, refund_reason_id: args.refund_reason_id, note: args.note }),
      );
      const after = await loadPayments(id);
      const status = (await medusa.get(`/admin/orders/${id}`, { fields: "id,payment_status" })).order.payment_status;
      return { ok: true, order_id: id, payment_status: status, payment: after.payments.find((item) => item.id === payment.id) };
    },
  );
}
