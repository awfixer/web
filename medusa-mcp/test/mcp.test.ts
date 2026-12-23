import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { loadConfig, parseEnvText, PACKAGE_DIR, type MedusaConfig } from "../src/config.js";
import { assertSafeApiPath, MedusaClient } from "../src/medusa.js";
import { createServer } from "../src/server.js";
import { ok } from "../src/tools/helpers.js";

const MISSING_ENV_FILE = "/tmp/acwrest-medusa-mcp-test-missing.env";

type RecordedRequest = {
  method: string;
  path: string;
  query: URLSearchParams;
  headers: Headers;
  body: any;
};

const requests: RecordedRequest[] = [];
const issuedTokens = new Set<string>();
let loginCount = 0;

function issueJwt(): string {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(
    JSON.stringify({ sub: "user_test", exp: Math.floor(Date.now() / 1000) + 3600 }),
  ).toString("base64url");
  const token = `${header}.${payload}.signature`;
  issuedTokens.add(token);
  return token;
}

const product = {
  id: "prod_1",
  title: "Test Tee",
  subtitle: null,
  handle: "test-tee",
  status: "published",
  description: "A test product",
  thumbnail: "https://example.com/tee.jpg",
  images: [{ id: "img_1", url: "https://example.com/tee.jpg" }],
  options: [{ id: "opt_1", title: "Size", values: [{ id: "optval_1", value: "M" }] }],
  variants: [
    {
      id: "variant_1",
      title: "M",
      sku: "TEE-M",
      barcode: null,
      ean: null,
      manage_inventory: true,
      allow_backorder: false,
      weight: 200,
      options: [{ option_id: "opt_1", value: "M", option: { title: "Size" } }],
      prices: [
        { id: "price_1", currency_code: "eur", amount: 19.99, rules: {}, min_quantity: null },
        { id: "price_2", currency_code: "usd", amount: 24.99, rules: {}, min_quantity: null },
      ],
      inventory_items: [{ inventory_item_id: "iitem_1" }],
    },
  ],
  categories: [{ id: "pcat_1", name: "Shirts" }],
  collection: { id: "pcol_1", title: "Summer" },
  tags: [{ id: "ptag_1", value: "cotton" }],
  sales_channels: [{ id: "sc_1", name: "Default Sales Channel" }],
  shipping_profile: { id: "sp_1", name: "Default Shipping Profile" },
  discountable: true,
  weight: 200,
  metadata: { test_item: true },
  updated_at: "2026-12-20T12:00:00.000Z",
};

const orderSummary = {
  id: "order_1",
  display_id: 1042,
  created_at: "2026-12-20T10:00:00.000Z",
  status: "pending",
  payment_status: "awaiting",
  fulfillment_status: "not_fulfilled",
  email: "buyer@example.com",
  total: 46.98,
  currency_code: "eur",
  customer: { id: "cus_1", first_name: "Ada", last_name: "Lovelace" },
  shipping_address: { city: "Berlin", country_code: "de" },
  items: [{ quantity: 2 }],
};

const orderDetail = {
  ...orderSummary,
  customer_id: "cus_1",
  subtotal: 39.98,
  shipping_total: 5,
  tax_total: 2,
  discount_total: 0,
  customer: { id: "cus_1", first_name: "Ada", last_name: "Lovelace" },
  items: [
    {
      id: "item_1",
      product_title: "Test Tee",
      variant_title: "M",
      variant_sku: "TEE-M",
      variant_id: "variant_1",
      quantity: 2,
      unit_price: 19.99,
      total: 39.98,
      detail: { fulfilled_quantity: 0, shipped_quantity: 0 },
      adjustments: [],
    },
  ],
  shipping_address: {
    first_name: "Ada",
    last_name: "Lovelace",
    address_1: "1 Test Street",
    city: "Berlin",
    postal_code: "10115",
    country_code: "de",
  },
  billing_address: null,
  shipping_methods: [{ name: "Standard", amount: 5 }],
  fulfillments: [],
  payment_collections: [],
  returns: [],
  metadata: { note: "test" },
};

const inventoryItem = {
  id: "iitem_1",
  sku: "TEE-M",
  title: "Test Tee M",
  location_levels: [
    {
      location_id: "loc_1",
      stocked_quantity: 5,
      reserved_quantity: 1,
      available_quantity: 4,
      incoming_quantity: 0,
    },
  ],
};

let mock: ReturnType<typeof Bun.serve>;
let baseUrl: string;

beforeAll(() => {
  mock = Bun.serve({
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      const text = await req.text();
      let body: any = undefined;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          body = text;
        }
      }
      const recorded: RecordedRequest = {
        method: req.method,
        path: url.pathname,
        query: url.searchParams,
        headers: req.headers,
        body,
      };
      requests.push(recorded);

      const json = (data: unknown, status = 200) => Response.json(data, { status });

      // Admin user login used for JWT auth mode (and for the /admin/mpn/* plugin routes).
      if (req.method === "POST" && url.pathname === "/auth/user/emailpass") {
        loginCount++;
        if (body?.email === "admin@example.com" && body?.password === "secret") {
          return json({ token: issueJwt() });
        }
        return json({ message: "Invalid email or password" }, 401);
      }

      if (req.method === "GET" && url.pathname === "/admin/mpn/templates") {
        const bearer = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
        if (!bearer || !issuedTokens.has(bearer)) return json({ message: "Unauthorized" }, 401);
        return json({ templates: [{ id: "tpl_1", label: "Order confirmation" }] });
      }

      const auth = req.headers.get("authorization");
      const expectedAuth = "Basic " + Buffer.from("sk_test:").toString("base64");
      const bearer = auth?.startsWith("Bearer ") ? auth.slice(7) : undefined;
      if (url.pathname.startsWith("/admin/") && auth !== expectedAuth && !(bearer && issuedTokens.has(bearer))) {
        return json({ message: "Unauthorized" }, 401);
      }

      if (req.method === "GET" && url.pathname === "/admin/stores") {
        return json({
          stores: [
            {
              id: "store_1",
              name: "Test Store",
              default_sales_channel_id: "sc_1",
              default_region_id: "reg_1",
              default_location_id: "loc_1",
              supported_currencies: [{ currency_code: "eur" }],
            },
          ],
          count: 1,
        });
      }
      if (req.method === "GET" && url.pathname === "/admin/regions") {
        return json({
          regions: [{ id: "reg_1", name: "Europe", currency_code: "eur", countries: [{ iso_2: "de" }] }],
          count: 1,
        });
      }
      if (req.method === "GET" && url.pathname === "/admin/sales-channels") {
        return json({ sales_channels: [{ id: "sc_1", name: "Default Sales Channel", is_disabled: false }], count: 1 });
      }
      if (req.method === "GET" && url.pathname === "/admin/stock-locations") {
        return json({
          stock_locations: [{ id: "loc_1", name: "Warehouse", address: { city: "Berlin", country_code: "de" } }],
          count: 1,
        });
      }
      if (req.method === "GET" && url.pathname === "/admin/shipping-options") {
        return json({
          shipping_options: [
            {
              id: "so_1",
              name: "Standard",
              price_type: "flat",
              service_zone: { name: "Europe" },
              prices: [{ currency_code: "eur", amount: 5, price_rules: [] }],
            },
          ],
        });
      }
      if (req.method === "GET" && url.pathname === "/admin/shipping-profiles") {
        return json({ shipping_profiles: [{ id: "sp_1", name: "Default Shipping Profile", type: "default" }] });
      }
      if (req.method === "GET" && url.pathname === "/admin/return-reasons") {
        return json({ return_reasons: [{ id: "rr_1", value: "damaged", label: "Damaged" }] });
      }
      if (req.method === "GET" && url.pathname === "/admin/refund-reasons") {
        return json({ refund_reasons: [{ id: "ref_1", label: "Return" }] });
      }

      if (req.method === "GET" && url.pathname === "/admin/product-tags") {
        return json({ product_tags: [], count: 0 });
      }
      if (req.method === "POST" && url.pathname === "/admin/product-tags") {
        return json({ product_tag: { id: "ptag_new", value: body.value } });
      }
      if (req.method === "GET" && url.pathname === "/admin/products") {
        if (url.searchParams.get("handle") === "test-tee") {
          return json({ products: [{ id: "prod_1" }], count: 1 });
        }
        return json({
          products: [
            {
              id: "prod_1",
              title: "Test Tee",
              handle: "test-tee",
              status: "published",
              updated_at: "2026-12-20T12:00:00.000Z",
              variants: [{ id: "variant_1", title: "M", sku: "TEE-M" }],
            },
          ],
          count: 1,
          offset: 0,
        });
      }
      if (req.method === "GET" && url.pathname === "/admin/products/prod_1") {
        return json({ product });
      }
      if (req.method === "POST" && url.pathname === "/admin/products") {
        return json(
          {
            product: {
              ...product,
              id: "prod_new",
              title: body.title,
              handle: "new-product",
              status: body.status,
              variants: [{ id: "variant_new", title: body.title, sku: body.variants?.[0]?.sku }],
            },
          },
          200,
        );
      }

      if (req.method === "GET" && url.pathname === "/admin/orders") {
        return json({ orders: [orderSummary], count: 1, offset: 0 });
      }
      if (req.method === "GET" && url.pathname === "/admin/orders/order_1") {
        return json({ order: orderDetail });
      }
      if (req.method === "GET" && url.pathname === "/admin/returns") {
        return json({ returns: [], count: 0 });
      }
      if (req.method === "POST" && url.pathname === "/admin/orders/order_1/cancel") {
        return json({ order: { ...orderDetail, status: "canceled" } });
      }

      if (req.method === "GET" && url.pathname === "/admin/inventory-items") {
        return json({ inventory_items: [inventoryItem], count: 1, offset: 0 });
      }
      if (req.method === "GET" && url.pathname === "/admin/inventory-items/iitem_1") {
        return json({ inventory_item: inventoryItem });
      }
      if (req.method === "POST" && url.pathname === "/admin/inventory-items/iitem_1/location-levels/loc_1") {
        return json({ location_level: { ...inventoryItem.location_levels[0], stocked_quantity: body.stocked_quantity } });
      }

      if (req.method === "GET" && url.pathname === "/admin/subscriptions") {
        return json({ subscriptions: [{ id: "sub_1", status: "active" }], count: 1, limit: 20, offset: 0 });
      }
      if (req.method === "GET" && url.pathname === "/admin/subscriptions/sub_1") {
        return json({ subscription: { id: "sub_1", status: "active", reference: "SUB-1" } });
      }
      if (req.method === "POST" && /^\/admin\/subscriptions\/sub_1\/(pause|resume|cancel|schedule-plan-change|payment-method)$/.test(url.pathname)) {
        return json({ subscription: { id: "sub_1", status: "active" }, body });
      }
      if (req.method === "GET" && url.pathname === "/admin/subscription-offers") {
        return json({ plan_offers: [{ id: "offer_1", name: "Pro monthly" }], count: 1, limit: 20, offset: 0 });
      }
      if (req.method === "GET" && url.pathname === "/admin/subscription-offers/offer_1") {
        return json({ plan_offer: { id: "offer_1", name: "Pro monthly", allowed_frequencies: [{ interval: "month", value: 1 }] } });
      }
      if (req.method === "POST" && (url.pathname === "/admin/subscription-offers" || url.pathname === "/admin/subscription-offers/offer_1")) {
        return json({ plan_offer: { id: url.pathname.endsWith("/offer_1") ? "offer_1" : "offer_new", ...body } });
      }
      if (req.method === "POST" && url.pathname === "/admin/subscription-offers/offer_1/toggle") {
        return json({ plan_offer: { id: "offer_1", is_enabled: body.is_enabled } });
      }
      if (req.method === "GET" && url.pathname === "/admin/store-credit-accounts") {
        return json({
          store_credit_accounts: [{ id: "sc_acc_1", customer_id: "cus_1", currency_code: "usd", balance: 30 }],
          count: 1,
          limit: 20,
          offset: 0,
        });
      }
      if (req.method === "GET" && url.pathname === "/admin/store-credit-accounts/sc_acc_1") {
        return json({ store_credit_account: { id: "sc_acc_1", balance: 30 } });
      }
      if (req.method === "GET" && url.pathname === "/admin/store-credit-accounts/sc_acc_1/transactions") {
        return json({ transactions: [{ id: "sc_trx_1", type: "credit", amount: 30 }], count: 1, limit: 20, offset: 0 });
      }
      if (req.method === "POST" && url.pathname === "/admin/store-credit-accounts") {
        return json({ store_credit_account: { id: "sc_acc_new", ...body, balance: 0 } });
      }
      if (req.method === "POST" && /^\/admin\/store-credit-accounts\/sc_acc_1\/(credit|debit)$/.test(url.pathname)) {
        return json({ store_credit_account: { id: "sc_acc_1", balance: url.pathname.endsWith("/credit") ? 55 : 10, body } });
      }
      if (req.method === "GET" && url.pathname === "/admin/echo") {
        return json({ ok: true, query: Object.fromEntries(url.searchParams) });
      }

      return json({ message: `mock route not found: ${req.method} ${url.pathname}` }, 404);
    },
  });
  baseUrl = `http://127.0.0.1:${mock.port}`;
});

afterAll(() => {
  mock?.stop(true);
});

function makeConfig(overrides: Record<string, string> = {}, configOverrides: Partial<MedusaConfig> = {}): MedusaConfig {
  const cfg = loadConfig({
    MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
    MEDUSA_BACKEND_URL: baseUrl,
    MEDUSA_API_KEY: "sk_test",
    MEDUSA_MCP_READ_ONLY: "false",
    MEDUSA_MCP_CONFIRM_DESTRUCTIVE: "false",
    ...overrides,
  });
  return { ...cfg, ...configOverrides };
}

async function connect(cfg: MedusaConfig) {
  const server = createServer(new MedusaClient(cfg), cfg);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const client = new Client({ name: "medusa-mcp-test", version: "0.0.1" });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function textOf(result: any): string {
  const content = result?.content ?? [];
  const text = content.find((item: any) => item.type === "text");
  return text?.text ?? "";
}

describe("output safety", () => {
  test("truncation always leaves parseable JSON and keeps a marker + data", () => {
    const payload = {
      orders: Array.from({ length: 400 }, (_, index) => ({
        id: `order_${index}`,
        note: `line-${index} ${"x".repeat(300)} "quoted\" backslash\\`,
        items: [{ sku: "TEE-M", totals: { total: 39.98 } }],
      })),
    };
    const result = ok(payload);
    const text = textOf(result);
    expect(text.length).toBeLessThan(90_000);
    const parsed = JSON.parse(text);
    expect(parsed.truncated).toBe(true);
    expect(parsed.dropped).toBeGreaterThan(0);
    expect(parsed.data.orders[0].id).toBe("order_0");
    expect(parsed.data.orders.length).toBeLessThan(400);
  });

  test("oversized payloads without a list still ship parseable JSON", () => {
    const result = ok({ blob: "y".repeat(120_000) });
    const parsed = JSON.parse(textOf(result));
    expect(parsed.truncated).toBe(true);
    expect(parsed.data).toBeUndefined();
  });

  test("paths cannot traverse to another endpoint", () => {
    for (const bad of [
      "https://example.com",
      "//admin/api-keys",
      "/admin/../users",
      "/admin/orders/..",
      "/admin/orders?expand=1",
      "/admin/orders/x%20y",
      "/admin/orders#a",
    ]) {
      expect(() => assertSafeApiPath(bad)).toThrow();
    }
    for (const good of ["/admin/orders", "/admin/orders/order_1", "/admin/mpn/templates", "/admin/products/prod_1/variants"]) {
      expect(() => assertSafeApiPath(good)).not.toThrow();
    }
  });
});

describe("config", () => {
  test("parses quoted env lines and comments", () => {
    const parsed = parseEnvText('# comment\nFOO=bar\nexport QUOTED="hello world"\nSINGLE=\'x\'\nEMPTY=\n');
    expect(parsed).toEqual({ FOO: "bar", QUOTED: "hello world", SINGLE: "x", EMPTY: "" });
  });

  test("reports a missing secret key without crashing", () => {
    const cfg = loadConfig({ MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE, MEDUSA_BACKEND_URL: baseUrl });
    expect(cfg.configError).toContain("MEDUSA_API_KEY is not set");
    expect(cfg.backendUrl).toBe(baseUrl);
  });

  test("rejects a publishable key", () => {
    const cfg = loadConfig({
      MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
      MEDUSA_BACKEND_URL: baseUrl,
      MEDUSA_API_KEY: "pk_test",
    });
    expect(cfg.configError).toContain("publishable key");
  });

  test("accepts admin email/password credentials without an API key", () => {
    const cfg = loadConfig({
      MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
      MEDUSA_BACKEND_URL: baseUrl,
      MEDUSA_ADMIN_EMAIL: "admin@example.com",
      MEDUSA_ADMIN_PASSWORD: "secret",
    });
    expect(cfg.configError).toBeUndefined();
    expect(cfg.adminEmail).toBe("admin@example.com");
    expect(cfg.apiKey).toBe("");
  });

  test("rejects partial admin credentials when no API key is set", () => {
    const cfg = loadConfig({
      MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
      MEDUSA_BACKEND_URL: baseUrl,
      MEDUSA_ADMIN_EMAIL: "admin@example.com",
    });
    expect(cfg.configError).toContain("MEDUSA_ADMIN_EMAIL/MEDUSA_ADMIN_PASSWORD are not both set");
    expect(cfg.adminEmail).toBeUndefined();
  });

  test("validates toolsets", () => {
    const cfg = loadConfig({
      MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
      MEDUSA_BACKEND_URL: baseUrl,
      MEDUSA_API_KEY: "sk_test",
      MEDUSA_MCP_TOOLSETS: "orders,products",
    });
    expect(cfg.configError).toBeUndefined();
    expect([...cfg.toolsets!]).toEqual(["orders", "products"]);

    const bad = loadConfig({
      MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
      MEDUSA_BACKEND_URL: baseUrl,
      MEDUSA_API_KEY: "sk_test",
      MEDUSA_MCP_TOOLSETS: "orders,nope",
    });
    expect(bad.configError).toContain("Unknown MEDUSA_MCP_TOOLSETS");
  });
});

describe("MCP server", () => {
  test("lists read and write tools when writable", async () => {
    const connection = await connect(makeConfig());
    const tools = (await connection.client.listTools()).tools;
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("get_store_info");
    expect(names).toContain("list_orders");
    expect(names).toContain("get_order");
    expect(names).toContain("list_products");
    expect(names).toContain("create_product");
    expect(names).toContain("delete_product");
    expect(names).toContain("set_stock_level");
    expect(names).toContain("list_subscriptions");
    expect(names).toContain("cancel_subscription");
    expect(names).toContain("save_plan_offer");
    expect(names).toContain("toggle_plan_offer");
    expect(names).toContain("list_store_credit_accounts");
    expect(names).toContain("credit_store_credit_account");
    expect(names).toContain("debit_store_credit_account");
    expect(names).toContain("medusa_request");
    expect(names).not.toContain("save_product");
    const debitCredit = tools.find((tool) => tool.name === "debit_store_credit_account")!;
    expect(debitCredit.annotations?.destructiveHint).toBe(true);
    const listOffers = tools.find((tool) => tool.name === "list_plan_offers")!;
    expect(listOffers.annotations?.readOnlyHint).toBe(true);
    const deleteProduct = tools.find((tool) => tool.name === "delete_product")!;
    expect(deleteProduct.annotations?.destructiveHint).toBe(true);
    const listOrders = tools.find((tool) => tool.name === "list_orders")!;
    expect(listOrders.annotations?.readOnlyHint).toBe(true);
    await connection.close();
  });

  test("hides write tools in read-only mode and restricts medusa_request to GET", async () => {
    const connection = await connect(makeConfig({ MEDUSA_MCP_READ_ONLY: "true" }));
    const tools = (await connection.client.listTools()).tools;
    const names = tools.map((tool) => tool.name);
    expect(names).toContain("list_orders");
    expect(names).not.toContain("cancel_order");
    expect(names).not.toContain("create_product");
    expect(names).toContain("get_subscription");
    expect(names).toContain("list_plan_offers");
    expect(names).toContain("list_store_credit_accounts");
    expect(names).not.toContain("pause_subscription");
    expect(names).not.toContain("save_plan_offer");
    expect(names).not.toContain("credit_store_credit_account");
    expect(names).not.toContain("debit_store_credit_account");
    const raw = tools.find((tool) => tool.name === "medusa_request")!;
    const schema = raw.inputSchema as any;
    expect(schema.properties.method.enum).toEqual(["GET"]);
    await connection.close();
  });

  test("get_store_info returns store metadata and config summary", async () => {
    const connection = await connect(makeConfig());
    const result = await connection.client.callTool({ name: "get_store_info", arguments: {} });
    expect(result.isError).not.toBe(true);
    const data = JSON.parse(textOf(result));
    expect(data.store.name).toBe("Test Store");
    expect(data.regions[0].countries).toEqual(["de"]);
    expect(data.stock_locations[0].id).toBe("loc_1");
    expect(data.server.backend_url).toBe(baseUrl);
    expect(data.server.read_only).toBe(false);
    expect(textOf(result)).not.toContain("sk_test");
    await connection.close();
  });

  test("lists products, gets a product by handle and creates a simple product", async () => {
    const connection = await connect(makeConfig());
    const list = await connection.client.callTool({ name: "list_products", arguments: {} });
    expect(JSON.parse(textOf(list)).products[0].title).toBe("Test Tee");

    const detail = await connection.client.callTool({ name: "get_product", arguments: { product_id: "test-tee" } });
    const detailData = JSON.parse(textOf(detail));
    expect(detailData.id).toBe("prod_1");
    expect(detailData.variants[0].prices[1].currency).toBe("usd");

    requests.length = 0;
    const created = await connection.client.callTool({
      name: "create_product",
      arguments: {
        title: "New Product",
        prices: [{ currency_code: "EUR", amount: 12.5 }],
        sku: "NEW-1",
        tags: ["new"],
      },
    });
    expect(created.isError).not.toBe(true);
    const createRequest = requests.find((request) => request.method === "POST" && request.path === "/admin/products")!;
    expect(createRequest).toBeTruthy();
    expect(createRequest.body.title).toBe("New Product");
    expect(createRequest.body.options).toEqual([{ title: "Default option", values: ["Default option value"] }]);
    expect(createRequest.body.variants[0].prices).toEqual([{ currency_code: "eur", amount: 12.5 }]);
    expect(createRequest.body.variants[0].sku).toBe("NEW-1");
    expect(JSON.parse(textOf(created)).product.id).toBe("prod_new");
    await connection.close();
  });

  test("lists and gets orders by display id", async () => {
    const connection = await connect(makeConfig());
    const list = await connection.client.callTool({ name: "list_orders", arguments: { fulfillment_status: ["not_fulfilled"] } });
    const listData = JSON.parse(textOf(list));
    expect(listData.orders[0].display_id).toBe(1042);
    expect(listData.orders[0].items).toBe(2);

    const detail = await connection.client.callTool({ name: "get_order", arguments: { order: "1042" } });
    const detailData = JSON.parse(textOf(detail));
    expect(detailData.items[0].sku).toBe("TEE-M");
    expect(detailData.shipping_address.city).toBe("Berlin");
    expect(detailData.payments).toEqual([]);
    await connection.close();
  });

  test("adjusts stock levels by SKU", async () => {
    const connection = await connect(makeConfig());
    const result = await connection.client.callTool({
      name: "set_stock_level",
      arguments: { sku: "TEE-M", adjust_by: 3 },
    });
    expect(result.isError).not.toBe(true);
    const data = JSON.parse(textOf(result));
    expect(data.stocked_before).toBe(5);
    expect(data.stocked_after).toBe(8);
    await connection.close();
  });

  test("raw request reaches custom plugin routes and blocks credential writes", async () => {
    const connection = await connect(makeConfig());
    requests.length = 0;
    const ok = await connection.client.callTool({
      name: "medusa_request",
      arguments: { method: "GET", path: "/admin/subscriptions", query: { status: "active", limit: 5 } },
    });
    expect(ok.isError).not.toBe(true);
    const data = JSON.parse(textOf(ok));
    expect(data.subscriptions[0].id).toBe("sub_1");
    const request = requests.find((item) => item.path === "/admin/subscriptions")!;
    expect(request.query.get("status")).toBe("active");
    expect(request.query.get("limit")).toBe("5");

    requests.length = 0;
    const blocked = await connection.client.callTool({
      name: "medusa_request",
      arguments: { method: "POST", path: "/admin/api-keys", body: { title: "nope", type: "secret" } },
    });
    expect(blocked.isError).toBe(true);
    expect(textOf(blocked)).toContain("blocked for safety");
    expect(requests.some((item) => item.method === "POST")).toBe(false);

    const traversal = await connection.client.callTool({
      name: "medusa_request",
      arguments: { method: "GET", path: "/admin/../store/products" },
    });
    expect(traversal.isError).toBe(true);
    expect(textOf(traversal)).toContain("path must start with /admin/");
    await connection.close();
  });

  test("uses admin JWT auth for plugin routes, caches the token, and re-authenticates on 401", async () => {
    issuedTokens.clear();
    loginCount = 0;
    const cfg = makeConfig({ MEDUSA_API_KEY: "", MEDUSA_ADMIN_EMAIL: "admin@example.com", MEDUSA_ADMIN_PASSWORD: "secret" });
    const connection = await connect(cfg);
    const first = await connection.client.callTool({ name: "medusa_request", arguments: { method: "GET", path: "/admin/mpn/templates" } });
    expect(first.isError).not.toBe(true);
    expect(JSON.parse(textOf(first)).templates[0].id).toBe("tpl_1");
    expect(loginCount).toBe(1);
    const loginRequest = requests.find((item) => item.path === "/auth/user/emailpass")!;
    expect(loginRequest.body).toEqual({ email: "admin@example.com", password: "secret" });

    const second = await connection.client.callTool({ name: "get_store_info", arguments: {} });
    const secondData = JSON.parse(textOf(second));
    expect(secondData.server.auth_mode).toBe("admin-jwt");
    expect(loginCount).toBe(1); // token was cached

    // Simulate the JWT being rejected/expired server-side: the client should log in again and retry once.
    issuedTokens.clear();
    loginCount = 0;
    const retried = await connection.client.callTool({ name: "medusa_request", arguments: { method: "GET", path: "/admin/mpn/templates" } });
    expect(retried.isError).not.toBe(true);
    expect(JSON.parse(textOf(retried)).templates[0].id).toBe("tpl_1");
    expect(loginCount).toBe(1);
    await connection.close();
  });

  test("reports invalid admin credentials as a tool error", async () => {
    const cfg = makeConfig({ MEDUSA_API_KEY: "", MEDUSA_ADMIN_EMAIL: "admin@example.com", MEDUSA_ADMIN_PASSWORD: "wrong" });
    const connection = await connect(cfg);
    const result = await connection.client.callTool({ name: "get_store_info", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("Medusa admin login failed (401)");
    await connection.close();
  });

  test("includes Cloudflare Access headers when configured", async () => {
    const connection = await connect(
      makeConfig({ CF_ACCESS_CLIENT_ID: "access-id", CF_ACCESS_CLIENT_SECRET: "access-secret" }),
    );
    requests.length = 0;
    await connection.client.callTool({ name: "medusa_request", arguments: { method: "GET", path: "/admin/echo" } });
    const request = requests.find((item) => item.path === "/admin/echo")!;
    expect(request.headers.get("cf-access-client-id")).toBe("access-id");
    expect(request.headers.get("cf-access-client-secret")).toBe("access-secret");
    await connection.close();
  });

  test("manages subscriptions, plan offers, and store credit through dedicated tools", async () => {
    const connection = await connect(makeConfig());
    requests.length = 0;

    const list = await connection.client.callTool({ name: "list_subscriptions", arguments: { status: ["active"] } });
    expect(list.isError).not.toBe(true);
    expect(JSON.parse(textOf(list)).subscriptions[0].id).toBe("sub_1");
    expect(requests[0]?.path).toBe("/admin/subscriptions");
    expect(requests[0]?.query.get("status[]")).toBe("active");

    const paused = await connection.client.callTool({
      name: "pause_subscription",
      arguments: { subscription_id: "sub_1", reason: "Customer asked" },
    });
    expect(paused.isError).not.toBe(true);
    const pauseRequest = requests.find((request) => request.path === "/admin/subscriptions/sub_1/pause");
    expect(pauseRequest?.body).toEqual({ reason: "Customer asked" });

    const detail = await connection.client.callTool({ name: "get_subscription", arguments: { subscription_id: "sub_1" } });
    expect(JSON.parse(textOf(detail)).subscription.reference).toBe("SUB-1");

    requests.length = 0;
    const created = await connection.client.callTool({
      name: "save_plan_offer",
      arguments: {
        name: "Pro monthly",
        scope: "product",
        product_id: "prod_pro",
        allowed_frequencies: [{ interval: "month", value: 1 }],
      },
    });
    expect(created.isError).not.toBe(true);
    const createRequest = requests.find((request) => request.method === "POST" && request.path === "/admin/subscription-offers");
    expect(createRequest?.body).toMatchObject({
      name: "Pro monthly",
      scope: "product",
      product_id: "prod_pro",
      is_enabled: true,
      allowed_frequencies: [{ interval: "month", value: 1 }],
    });

    requests.length = 0;
    const updated = await connection.client.callTool({
      name: "save_plan_offer",
      arguments: { offer_id: "offer_1", is_enabled: false, discounts: null },
    });
    expect(updated.isError).not.toBe(true);
    const updateRequest = requests.find((request) => request.path === "/admin/subscription-offers/offer_1");
    expect(updateRequest?.body).toEqual({ is_enabled: false, discounts: null });

    const toggled = await connection.client.callTool({
      name: "toggle_plan_offer",
      arguments: { offer_id: "offer_1", is_enabled: true },
    });
    expect(toggled.isError).not.toBe(true);

    const offers = await connection.client.callTool({ name: "list_plan_offers", arguments: { frequency: "month" } });
    expect(JSON.parse(textOf(offers)).plan_offers[0].id).toBe("offer_1");

    requests.length = 0;
    const accounts = await connection.client.callTool({ name: "list_store_credit_accounts", arguments: { customer_id: "cus_1" } });
    expect(accounts.isError).not.toBe(true);
    expect(JSON.parse(textOf(accounts)).store_credit_accounts[0].balance).toBe(30);
    expect(requests[0]?.query.get("customer_id")).toBe("cus_1");

    const credit = await connection.client.callTool({
      name: "credit_store_credit_account",
      arguments: { account_id: "sc_acc_1", amount: 25, note: "Refund" },
    });
    expect(credit.isError).not.toBe(true);
    const debit = await connection.client.callTool({
      name: "debit_store_credit_account",
      arguments: { account_id: "sc_acc_1", amount: 5 },
    });
    expect(debit.isError).not.toBe(true);
    expect(requests.some((request) => request.path === "/admin/store-credit-accounts/sc_acc_1/credit" && request.body?.amount === 25)).toBe(true);
    expect(requests.some((request) => request.path === "/admin/store-credit-accounts/sc_acc_1/debit" && request.body?.amount === 5)).toBe(true);

    await connection.close();
  });

  test("gives a helpful error when credentials are missing", async () => {
    const cfg = loadConfig({ MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE, MEDUSA_BACKEND_URL: baseUrl });
    const connection = await connect({ ...cfg, confirmDestructive: false });
    const result = await connection.client.callTool({ name: "get_store_info", arguments: {} });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain("MEDUSA_API_KEY is not set");
    await connection.close();
  });

  test("connects over stdio and lists tools", async () => {
    const transport = new StdioClientTransport({
      command: "bun",
      args: ["run", "src/index.ts"],
      cwd: PACKAGE_DIR,
      env: {
        ...process.env,
        MEDUSA_MCP_ENV_FILE: MISSING_ENV_FILE,
        MEDUSA_BACKEND_URL: baseUrl,
        MEDUSA_API_KEY: "sk_test",
        MEDUSA_MCP_READ_ONLY: "true",
        MEDUSA_MCP_CONFIRM_DESTRUCTIVE: "false",
      },
      stderr: "pipe",
    });
    const client = new Client({ name: "stdio-test", version: "0.0.1" });
    await client.connect(transport);
    const names = (await client.listTools()).tools.map((tool) => tool.name);
    expect(names).toContain("get_store_info");
    expect(names).toContain("medusa_request");
    expect(names).not.toContain("cancel_order");
    await client.close();
  });
});
