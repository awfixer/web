import { z } from "zod";
import {
  addressSchema,
  defined,
  DESTRUCTIVE,
  idList,
  limitSchema,
  metadataSchema,
  offsetSchema,
  ORDER_LIST_FIELDS,
  RO,
  round2,
  summarizeOrder,
  UPDATE,
  type ToolContext,
} from "./helpers.js";

const CUSTOMER_FIELDS = "id,email,first_name,last_name,company_name,phone,has_account,created_at";

const shapeCustomer = (customer: any) => ({
  id: customer.id,
  email: customer.email,
  first_name: customer.first_name,
  last_name: customer.last_name,
  company_name: customer.company_name,
  phone: customer.phone,
  has_account: customer.has_account,
  created_at: customer.created_at,
  groups: customer.groups?.map((group: any) => ({ id: group.id, name: group.name })),
  addresses: customer.addresses?.map((address: any) => ({
    id: address.id,
    name: [address.first_name, address.last_name].filter(Boolean).join(" ") || undefined,
    company: address.company,
    address_1: address.address_1,
    address_2: address.address_2,
    city: address.city,
    postal_code: address.postal_code,
    country_code: address.country_code,
    phone: address.phone,
    default_shipping: address.is_default_shipping || undefined,
    default_billing: address.is_default_billing || undefined,
  })),
  metadata: customer.metadata,
});

/** Customer detail with order history – shared by get_customer. Accepts an ID or an e-mail. */
export async function loadCustomerDetail(ctx: ToolContext, ref: string) {
  const { medusa } = ctx;
  let id = ref.trim();
  if (!id.startsWith("cus_")) {
    const hits = (await medusa.get("/admin/customers", { email: id, fields: "id", limit: 2 })).customers ?? [];
    if (hits.length !== 1) throw new Error(`Customer ${ref} not found (use a customer ID or e-mail).`);
    id = hits[0].id;
  }
  const [customer, orders] = await Promise.all([
    medusa.get(`/admin/customers/${id}`, { fields: "*addresses,*groups" }),
    medusa.listAll("/admin/orders", "orders", { customer_id: id, fields: ORDER_LIST_FIELDS, order: "-created_at" }, 1000),
  ]);
  const valid = orders.items.filter((order: any) => order.status !== "canceled" && order.status !== "draft");
  const spent: Record<string, number> = {};
  for (const order of valid) {
    const currency = (order.currency_code ?? "?").toUpperCase();
    spent[currency] = round2((spent[currency] ?? 0) + Number(order.total ?? 0));
  }
  return {
    customer: shapeCustomer(customer.customer),
    stats: {
      orders: valid.length,
      canceled: orders.items.length - valid.length,
      total_spent: spent,
      first_order: valid.at(-1)?.created_at,
      last_order: valid[0]?.created_at,
    },
    recent_orders: orders.items.slice(0, 10).map(summarizeOrder),
  };
}

export function registerCustomerTools(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm } = ctx;

  tool(
    "list_customers",
    {
      title: "List customers",
      description: "Searches customers by name, email or company, optionally within a customer group.",
      inputSchema: {
        q: z.string().optional().describe("Full-text search – name, email, company"),
        email: z.string().optional(),
        has_account: z.boolean().optional().describe("true = registered, false = guests"),
        group_id: z.string().optional().describe("Only members of this customer group"),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) => {
      const res = await medusa.get("/admin/customers", {
        fields: CUSTOMER_FIELDS,
        order: "-created_at",
        q: args.q,
        email: args.email,
        has_account: args.has_account,
        groups: args.group_id ? [args.group_id] : undefined,
        limit: args.limit,
        offset: args.offset,
      });
      return { count: res.count, offset: res.offset, customers: res.customers ?? [] };
    },
  );

  tool(
    "get_customer",
    {
      title: "Get customer",
      description: "Customer detail with addresses, groups and order history (count, total spent, recent orders).",
      inputSchema: { customer_id: z.string().describe("Customer ID (cus_…) or e-mail") },
      annotations: RO,
    },
    async (args) => loadCustomerDetail(ctx, args.customer_id),
  );

  tool(
    "list_customer_groups",
    {
      title: "List customer groups",
      description: "Customer groups (e.g. B2B, VIP) – used by price lists and promotions.",
      inputSchema: { q: z.string().optional(), limit: limitSchema, offset: offsetSchema },
      annotations: RO,
    },
    async (args) => {
      const res = await medusa.get("/admin/customer-groups", {
        fields: "id,name,metadata,created_at",
        q: args.q,
        order: "name",
        limit: args.limit,
        offset: args.offset,
      });
      return { count: res.count, offset: res.offset, customer_groups: res.customer_groups ?? [] };
    },
  );

  if (cfg.readOnly) return;

  tool(
    "save_customer",
    {
      title: "Create or update customer",
      description:
        "Without customer_id creates a customer (email required); with customer_id updates only the given fields. " +
        "Can also add an address and add/remove the customer from groups.",
      inputSchema: {
        customer_id: z.string().optional(),
        email: z.string().optional(),
        first_name: z.string().optional(),
        last_name: z.string().optional(),
        company_name: z.string().optional(),
        phone: z.string().optional(),
        metadata: metadataSchema,
        add_address: addressSchema
          .extend({
            is_default_shipping: z.boolean().optional(),
            is_default_billing: z.boolean().optional(),
          })
          .optional(),
        add_to_groups: idList("Customer group IDs to join"),
        remove_from_groups: idList("Customer group IDs to leave"),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const fields = defined({
        email: args.email,
        first_name: args.first_name,
        last_name: args.last_name,
        company_name: args.company_name,
        phone: args.phone,
        metadata: args.metadata,
      });
      let id = args.customer_id;
      let created = false;
      if (!id) {
        if (!args.email) throw new Error("email is required to create a customer.");
        id = (await medusa.post("/admin/customers", fields, { fields: "id" })).customer.id as string;
        created = true;
      } else if (Object.keys(fields).length) {
        await medusa.post(`/admin/customers/${id}`, fields, { fields: "id" });
      }
      if (args.add_address) await medusa.post(`/admin/customers/${id}/addresses`, args.add_address, { fields: "id" });
      if (args.add_to_groups?.length || args.remove_from_groups?.length) {
        await medusa.post(
          `/admin/customers/${id}/customer-groups`,
          defined({ add: args.add_to_groups, remove: args.remove_from_groups }),
        );
      }
      const customer = (
        await medusa.get(`/admin/customers/${id}`, { fields: `${CUSTOMER_FIELDS},*addresses,*groups` })
      ).customer;
      return { ok: true, created, customer: shapeCustomer(customer) };
    },
  );

  tool(
    "save_customer_group",
    {
      title: "Create or update customer group",
      description: "Without group_id creates a group (name required); with group_id renames it. Can add/remove customers.",
      inputSchema: {
        group_id: z.string().optional(),
        name: z.string().optional(),
        metadata: metadataSchema,
        add_customers: idList("Customer IDs to add"),
        remove_customers: idList("Customer IDs to remove"),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const fields = defined({ name: args.name, metadata: args.metadata });
      let id = args.group_id;
      let created = false;
      if (!id) {
        if (!args.name) throw new Error("name is required to create a group.");
        id = (await medusa.post("/admin/customer-groups", fields)).customer_group.id as string;
        created = true;
      } else if (Object.keys(fields).length) {
        await medusa.post(`/admin/customer-groups/${id}`, fields);
      }
      if (args.add_customers?.length || args.remove_customers?.length) {
        await medusa.post(
          `/admin/customer-groups/${id}/customers`,
          defined({ add: args.add_customers, remove: args.remove_customers }),
        );
      }
      const group = (await medusa.get(`/admin/customer-groups/${id}`, { fields: "id,name,metadata" })).customer_group;
      return { ok: true, created, customer_group: group };
    },
  );

  tool(
    "delete_customer_group",
    {
      title: "Delete customer group",
      description:
        "DELETES a customer group (the customers stay). Price lists and promotions targeting it stop applying. Confirm with the user first.",
      inputSchema: { group_id: z.string() },
      annotations: { ...DESTRUCTIVE, idempotentHint: true },
    },
    async (args, extra) => {
      const group = (await medusa.get(`/admin/customer-groups/${args.group_id}`, { fields: "id,name" })).customer_group;
      await confirm(extra, `Delete customer group "${group.name}"? Its customers stay.`);
      await medusa.delete(`/admin/customer-groups/${args.group_id}`);
      return { ok: true, deleted: args.group_id };
    },
  );
}
