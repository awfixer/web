import { z } from "zod";
import { MedusaError } from "../medusa.js";
import {
  CREATE,
  defined,
  DESTRUCTIVE,
  limitSchema,
  metadataSchema,
  normalizePrices,
  offsetSchema,
  priceSchema,
  RO,
  UPDATE,
  type ToolContext,
} from "./helpers.js";

const PRODUCT_STATUS = z.enum(["draft", "proposed", "published", "rejected"]);
const DEFAULT_OPTION = "Default option";
const DEFAULT_OPTION_VALUE = "Default option value";

const variantFields = {
  sku: z.string().optional(),
  barcode: z.string().optional(),
  ean: z.string().optional(),
  upc: z.string().optional(),
  manage_inventory: z.boolean().optional().describe("Track stock (default true)"),
  allow_backorder: z.boolean().optional().describe("Allow selling when out of stock"),
  weight: z.number().nonnegative().optional().describe("Grams"),
};

const newVariantSchema = z.object({
  title: z.string().optional().describe("Defaults to the option values, e.g. 'M / Red'"),
  options: z
    .record(z.string(), z.string())
    .optional()
    .describe("Option title -> value, e.g. { Size: 'M', Color: 'Red' }"),
  prices: z.array(priceSchema).min(1),
  ...variantFields,
  stock: z.number().int().min(0).optional().describe("Initial stocked quantity at location_id (or the only location)"),
});

/** Product detail – shared by get_product. Accepts an ID or a handle. */
export async function loadProductDetail(ctx: ToolContext, ref: string) {
  const { medusa } = ctx;
  let id = ref.trim();
  if (!id.startsWith("prod_")) {
    const hit = (await medusa.get("/admin/products", { handle: id, fields: "id", limit: 1 })).products?.[0];
    if (!hit) throw new Error(`Product ${ref} not found (use a product ID or handle).`);
    id = hit.id;
  }
  let product: any;
  try {
    product = (
      await medusa.get(`/admin/products/${id}`, {
        fields:
          "*variants,*variants.prices,*variants.inventory_items,*variants.options,*options,*options.values,*categories," +
          "*collection,*tags,*images,*sales_channels,*shipping_profile",
      })
    ).product;
  } catch (error) {
    if (!(error instanceof MedusaError) || error.status !== 400) throw error;
    product = (await medusa.get(`/admin/products/${id}`, { fields: "*variants,*variants.prices" })).product;
  }
  return {
    id: product.id,
    title: product.title,
    subtitle: product.subtitle,
    handle: product.handle,
    status: product.status,
    description: product.description,
    collection: product.collection ? { id: product.collection.id, title: product.collection.title } : undefined,
    categories: (product.categories ?? []).map((category: any) => ({ id: category.id, name: category.name })),
    tags: (product.tags ?? []).map((tag: any) => tag.value),
    thumbnail: product.thumbnail,
    images: (product.images ?? []).map((image: any) => image.url),
    sales_channels: product.sales_channels ? product.sales_channels.map((channel: any) => channel.name ?? channel.id) : undefined,
    shipping_profile: product.shipping_profile?.name,
    discountable: product.discountable,
    weight: product.weight ?? undefined,
    options: (product.options ?? []).map((option: any) => ({
      id: option.id,
      title: option.title,
      values: (option.values ?? []).map((value: any) => value.value),
    })),
    variants: (product.variants ?? []).map((variant: any) => ({
      id: variant.id,
      title: variant.title,
      sku: variant.sku,
      barcode: variant.barcode ?? undefined,
      ean: variant.ean ?? undefined,
      options: variant.options
        ? Object.fromEntries(variant.options.map((option: any) => [option.option?.title ?? option.option_id, option.value]))
        : undefined,
      manage_inventory: variant.manage_inventory,
      allow_backorder: variant.allow_backorder,
      weight: variant.weight ?? undefined,
      prices: (variant.prices ?? []).map((price: any) => ({
        currency: price.currency_code,
        amount: price.amount,
        rules: price.rules && Object.keys(price.rules).length ? price.rules : undefined,
        min_quantity: price.min_quantity ?? undefined,
      })),
      inventory_item_ids: (variant.inventory_items ?? []).map((item: any) => item.inventory_item_id),
    })),
    metadata: product.metadata,
    updated_at: product.updated_at,
  };
}

export function registerProductTools(ctx: ToolContext) {
  const { tool, medusa, cfg, confirm, resolveLocationId, resolveTagIds } = ctx;

  async function loadProduct(id: string, fields: string) {
    return (await medusa.get(`/admin/products/${id}`, { fields })).product;
  }

  /** Sets initial stock for newly created variants that track inventory. */
  async function stockNewVariants(
    productId: string,
    wanted: { sku?: string; title?: string; stock?: number }[],
    locationId?: string,
  ) {
    const todo = wanted.filter((item) => item.stock !== undefined);
    if (!todo.length) return [];
    const location = await resolveLocationId(locationId);
    const product = await loadProduct(productId, "id,*variants,*variants.inventory_items");
    const out: { sku?: string; inventory_item_id?: string; stocked: number | string }[] = [];
    for (const item of todo) {
      const variant = (product.variants ?? []).find(
        (candidate: any) => (item.sku && candidate.sku === item.sku) || (!item.sku && candidate.title === item.title),
      );
      const inventoryItemId = variant?.inventory_items?.[0]?.inventory_item_id;
      if (!inventoryItemId) {
        out.push({ sku: item.sku, stocked: "skipped – variant does not track inventory" });
        continue;
      }
      await medusa.post(`/admin/inventory-items/${inventoryItemId}/location-levels`, {
        location_id: location,
        stocked_quantity: item.stock,
      });
      out.push({ sku: item.sku, inventory_item_id: inventoryItemId, stocked: item.stock! });
    }
    return out;
  }

  /** Deletes inventory items left behind by deleted variants – only those with nothing reserved. */
  async function removeInventoryItems(ids: string[]) {
    const out: { id: string; sku?: string; result: string }[] = [];
    for (const id of ids) {
      let item: any;
      try {
        item = (await medusa.get(`/admin/inventory-items/${id}`, { fields: "id,sku,reserved_quantity" })).inventory_item;
      } catch (error) {
        if (error instanceof MedusaError && error.status === 404) {
          out.push({ id, result: "already deleted" });
          continue;
        }
        throw error;
      }
      if (Number(item.reserved_quantity ?? 0) > 0) {
        out.push({ id, sku: item.sku, result: `kept – ${item.reserved_quantity} reserved` });
        continue;
      }
      await medusa.delete(`/admin/inventory-items/${id}`);
      out.push({ id, sku: item.sku, result: "deleted" });
    }
    return out;
  }

  function variantTitle(variant: { title?: string; options?: Record<string, string> }, fallback: string) {
    return (
      variant.title ??
      (variant.options && Object.keys(variant.options).length ? Object.values(variant.options).join(" / ") : fallback)
    );
  }

  // ===== Read =====
  tool(
    "list_products",
    {
      title: "List products",
      description: "Lists products with their variants (SKUs). Filter by full-text, status, collection, category or tag.",
      inputSchema: {
        q: z.string().optional(),
        status: z.array(PRODUCT_STATUS).optional(),
        collection_id: z.string().optional(),
        category_id: z.string().optional(),
        tag_id: z.string().optional(),
        limit: limitSchema,
        offset: offsetSchema,
      },
      annotations: RO,
    },
    async (args) => {
      const res = await medusa.get("/admin/products", {
        fields: "id,title,handle,status,created_at,updated_at,variants.id,variants.title,variants.sku",
        order: "-updated_at",
        q: args.q,
        status: args.status,
        collection_id: args.collection_id ? [args.collection_id] : undefined,
        category_id: args.category_id ? [args.category_id] : undefined,
        tag_id: args.tag_id ? [args.tag_id] : undefined,
        limit: args.limit,
        offset: args.offset,
      });
      return {
        count: res.count,
        offset: res.offset,
        products: (res.products ?? []).map((product: any) => ({
          id: product.id,
          title: product.title,
          handle: product.handle,
          status: product.status,
          updated_at: product.updated_at,
          variants: (product.variants ?? []).map((variant: any) => ({
            id: variant.id,
            title: variant.title,
            sku: variant.sku,
          })),
        })),
      };
    },
  );

  tool(
    "get_product",
    {
      title: "Get product",
      description:
        "Product detail – variants, prices in all currencies, linked inventory items, options, categories, collection, tags, images and sales channels.",
      inputSchema: { product_id: z.string().describe("Product ID (prod_…) or handle") },
      annotations: RO,
    },
    async (args) => loadProductDetail(ctx, args.product_id),
  );

  if (cfg.readOnly) return;

  // ===== Product writes =====
  tool(
    "create_product",
    {
      title: "Create product",
      description:
        "Creates a product with its variants and prices. For a simple product without options pass just 'prices' (and optionally 'sku', 'stock'). " +
        "For variants define 'options' (e.g. Size: S, M, L) and one variant per combination. " +
        "Defaults: status draft, the store's default sales channel, the default shipping profile. Category and collection IDs come from list_catalog.",
      inputSchema: {
        title: z.string(),
        subtitle: z.string().optional(),
        description: z.string().optional(),
        handle: z.string().optional().describe("URL slug; derived from the title when omitted"),
        status: PRODUCT_STATUS.default("draft"),
        thumbnail: z.string().optional().describe("Image URL"),
        images: z.array(z.string()).optional().describe("Image URLs"),
        collection_id: z.string().optional(),
        category_ids: z.array(z.string()).optional(),
        tags: z.array(z.string()).optional().describe("Tag values; missing tags are created"),
        sales_channel_ids: z.array(z.string()).optional(),
        shipping_profile_id: z.string().optional(),
        discountable: z.boolean().optional(),
        weight: z.number().nonnegative().optional().describe("Grams"),
        metadata: z.record(z.string(), z.any()).optional(),
        options: z
          .array(z.object({ title: z.string(), values: z.array(z.string()).min(1) }))
          .optional()
          .describe("E.g. [{ title: 'Size', values: ['S','M','L'] }]"),
        variants: z.array(newVariantSchema).optional(),
        prices: z.array(priceSchema).optional().describe("Simple product: prices of its single variant"),
        sku: z.string().optional().describe("Simple product: SKU of its single variant"),
        stock: z.number().int().min(0).optional().describe("Simple product: initial stock"),
        location_id: z.string().optional().describe("Stock location for initial stock; defaults to the only one"),
      },
      annotations: CREATE,
    },
    async (args) => {
      let options = args.options;
      let variants = args.variants;
      if (!variants?.length) {
        if (!args.prices?.length) throw new Error("Provide 'variants', or 'prices' for a simple product.");
        if (options?.length) throw new Error("A product with options needs 'variants' – one per option combination.");
        variants = [{ title: args.title, prices: args.prices, sku: args.sku, stock: args.stock }];
      }
      if (!options?.length) {
        if (variants.length > 1) throw new Error("Multiple variants need 'options' to tell them apart.");
        options = [{ title: DEFAULT_OPTION, values: [DEFAULT_OPTION_VALUE] }];
        variants = variants.map((variant) => ({ ...variant, options: { [DEFAULT_OPTION]: DEFAULT_OPTION_VALUE } }));
      }
      for (const variant of variants) {
        for (const option of options) {
          const value = variant.options?.[option.title];
          if (!value) throw new Error(`Variant ${variant.sku ?? variant.title ?? ""} is missing a value for option "${option.title}".`);
          if (!option.values.includes(value)) option.values.push(value);
        }
      }

      let salesChannels = args.sales_channel_ids?.map((id) => ({ id }));
      if (!salesChannels) {
        const store = (await medusa.get("/admin/stores", { fields: "id,default_sales_channel_id" })).stores?.[0];
        if (store?.default_sales_channel_id) salesChannels = [{ id: store.default_sales_channel_id }];
      }
      let shippingProfileId = args.shipping_profile_id;
      if (!shippingProfileId) {
        const profiles: any[] =
          (await medusa.get("/admin/shipping-profiles", { fields: "id,type", limit: 100 })).shipping_profiles ?? [];
        shippingProfileId = (
          profiles.find((profile) => profile.type === "default") ?? (profiles.length === 1 ? profiles[0] : undefined)
        )?.id;
      }

      const body = defined({
        title: args.title,
        subtitle: args.subtitle,
        description: args.description,
        handle: args.handle,
        status: args.status,
        thumbnail: args.thumbnail ?? args.images?.[0],
        images: args.images?.map((url) => ({ url })),
        collection_id: args.collection_id,
        categories: args.category_ids?.map((id) => ({ id })),
        tags: args.tags ? await resolveTagIds(args.tags) : undefined,
        sales_channels: salesChannels,
        shipping_profile_id: shippingProfileId,
        discountable: args.discountable,
        weight: args.weight,
        metadata: args.metadata,
        options,
        variants: variants.map((variant) =>
          defined({
            title: variantTitle(variant, args.title),
            options: variant.options,
            prices: normalizePrices(variant.prices),
            sku: variant.sku,
            barcode: variant.barcode,
            ean: variant.ean,
            upc: variant.upc,
            manage_inventory: variant.manage_inventory,
            allow_backorder: variant.allow_backorder,
            weight: variant.weight,
          }),
        ),
      });
      const product = (
        await medusa.post("/admin/products", body, { fields: "id,title,handle,status,*variants" })
      ).product;
      const stock = await stockNewVariants(
        product.id,
        variants.map((variant) => ({ sku: variant.sku, title: variantTitle(variant, args.title), stock: variant.stock })),
        args.location_id,
      );
      return {
        ok: true,
        product: { id: product.id, title: product.title, handle: product.handle, status: product.status },
        variants: (product.variants ?? []).map((variant: any) => ({
          id: variant.id,
          title: variant.title,
          sku: variant.sku,
        })),
        stock: stock.length ? stock : undefined,
      };
    },
  );

  tool(
    "update_product",
    {
      title: "Update product",
      description:
        "Updates product fields – texts, status, handle, images, collection, categories, tags, sales channels, metadata. " +
        "Send only the fields that should change. Lists (category_ids, tags, images, sales_channel_ids) replace the previous list.",
      inputSchema: {
        product_id: z.string(),
        title: z.string().optional(),
        subtitle: z.string().optional(),
        description: z.string().optional(),
        handle: z.string().optional(),
        status: PRODUCT_STATUS.optional(),
        thumbnail: z.string().optional(),
        images: z.array(z.string()).optional().describe("Image URLs – replaces all images"),
        collection_id: z.string().nullable().optional().describe("null removes the product from its collection"),
        category_ids: z.array(z.string()).optional(),
        tags: z.array(z.string()).optional().describe("Tag values; missing tags are created"),
        sales_channel_ids: z.array(z.string()).optional(),
        shipping_profile_id: z.string().optional(),
        discountable: z.boolean().optional(),
        weight: z.number().nonnegative().optional(),
        metadata: metadataSchema,
      },
      annotations: UPDATE,
    },
    async ({ product_id, images, category_ids, tags, sales_channel_ids, ...fields }) => {
      const body: Record<string, unknown> = defined({
        ...fields,
        images: images?.map((url) => ({ url })),
        categories: category_ids?.map((id) => ({ id })),
        tags: tags ? await resolveTagIds(tags) : undefined,
        sales_channels: sales_channel_ids?.map((id) => ({ id })),
      });
      if (!Object.keys(body).length) throw new Error("Nothing to update.");
      const view = "id,title,subtitle,handle,status,thumbnail,collection_id,discountable,weight,*categories,*tags,*sales_channels";
      const shape = (product: any) => ({
        id: product.id,
        title: product.title,
        subtitle: product.subtitle,
        handle: product.handle,
        status: product.status,
        thumbnail: product.thumbnail,
        collection_id: product.collection_id,
        categories: product.categories?.map((category: any) => category.name),
        tags: product.tags?.map((tag: any) => tag.value),
        sales_channels: product.sales_channels?.map((channel: any) => channel.name ?? channel.id),
      });
      const before = await loadProduct(product_id, view);
      const res = await medusa.post(`/admin/products/${product_id}`, body, { fields: view });
      return { ok: true, before: shape(before), after: shape(res.product) };
    },
  );

  tool(
    "delete_product",
    {
      title: "Delete product",
      description:
        "DELETES the product with all its variants. Irreversible – get explicit confirmation from the user before calling. " +
        "'confirm_title' must match the product title exactly. By default the inventory items of its variants are deleted too " +
        "(only those with nothing reserved).",
      inputSchema: {
        product_id: z.string(),
        confirm_title: z.string().describe("The exact product title, as a safeguard against deleting the wrong product"),
        delete_inventory_items: z.boolean().default(true),
      },
      annotations: { ...DESTRUCTIVE, idempotentHint: true },
    },
    async (args, extra) => {
      const product = await loadProduct(args.product_id, "id,title,handle,status,*variants,*variants.inventory_items");
      if (product.title !== args.confirm_title) {
        throw new Error(`confirm_title does not match – the product is titled "${product.title}".`);
      }
      await confirm(
        extra,
        `Delete product "${product.title}" (${product.status}) with ${(product.variants ?? []).length} variant(s)? This cannot be undone.`,
      );
      const inventoryItemIds = [
        ...new Set<string>(
          (product.variants ?? []).flatMap((variant: any) =>
            (variant.inventory_items ?? []).map((item: any) => item.inventory_item_id),
          ),
        ),
      ].filter(Boolean);

      await medusa.delete(`/admin/products/${product.id}`);

      const inventory = args.delete_inventory_items ? await removeInventoryItems(inventoryItemIds) : [];
      return {
        ok: true,
        deleted_product: { id: product.id, title: product.title, handle: product.handle, status: product.status },
        variants_deleted: (product.variants ?? []).map((variant: any) => ({ id: variant.id, sku: variant.sku })),
        inventory_items: args.delete_inventory_items
          ? inventory
          : inventoryItemIds.map((id) => ({ id, result: "kept" })),
      };
    },
  );

  // ===== Variants =====
  tool(
    "create_variant",
    {
      title: "Create variant",
      description:
        "Adds a variant to an existing product, e.g. a new size. 'options' must name every product option; new option values are added automatically.",
      inputSchema: {
        product_id: z.string(),
        ...newVariantSchema.shape,
        location_id: z.string().optional().describe("Stock location for initial stock; defaults to the only one"),
      },
      annotations: CREATE,
    },
    async (args) => {
      const product = await loadProduct(args.product_id, "id,title,*options,*options.values");
      const productOptions: any[] = product.options ?? [];
      const given = args.options ?? {};
      if (
        productOptions.length === 1 &&
        !Object.keys(given).length &&
        productOptions[0].title === DEFAULT_OPTION
      ) {
        throw new Error(
          "The product has no real options (only the default one) – add an option in the admin first, or create a separate product.",
        );
      }
      for (const option of productOptions) {
        const value = given[option.title];
        if (!value) {
          throw new Error(
            `Missing value for option "${option.title}" (product options: ${productOptions.map((item) => item.title).join(", ")}).`,
          );
        }
        const values: string[] = (option.values ?? []).map((item: any) => item.value);
        if (!values.includes(value)) {
          await medusa.post(`/admin/products/${product.id}/options/${option.id}`, { values: [...values, value] });
        }
      }
      const unknown = Object.keys(given).filter((key) => !productOptions.some((option) => option.title === key));
      if (unknown.length) throw new Error(`Unknown option(s): ${unknown.join(", ")}`);

      const title = variantTitle(args, product.title);
      const res = await medusa.post(
        `/admin/products/${product.id}/variants`,
        defined({
          title,
          options: given,
          prices: normalizePrices(args.prices),
          sku: args.sku,
          barcode: args.barcode,
          ean: args.ean,
          upc: args.upc,
          manage_inventory: args.manage_inventory,
          allow_backorder: args.allow_backorder,
          weight: args.weight,
        }),
        { fields: "id,*variants" },
      );
      const variant = (res.product?.variants ?? []).find((item: any) =>
        args.sku ? item.sku === args.sku : item.title === title,
      );
      const stock = await stockNewVariants(
        product.id,
        [{ sku: args.sku, title, stock: args.stock }],
        args.location_id,
      );
      return {
        ok: true,
        product_id: product.id,
        variant: variant ? { id: variant.id, title: variant.title, sku: variant.sku } : undefined,
        stock: stock[0],
      };
    },
  );

  tool(
    "update_variant",
    {
      title: "Update variant",
      description:
        "Updates variant fields – title, SKU, barcodes, inventory tracking, backorders, weight, metadata. For prices use set_variant_price.",
      inputSchema: {
        product_id: z.string(),
        variant_id: z.string(),
        title: z.string().optional(),
        ...variantFields,
        metadata: metadataSchema,
      },
      annotations: UPDATE,
    },
    async ({ product_id, variant_id, ...fields }) => {
      const body = defined(fields);
      if (!Object.keys(body).length) throw new Error("Nothing to update.");
      const path = `/admin/products/${product_id}/variants/${variant_id}`;
      const view = "id,title,sku,barcode,ean,upc,manage_inventory,allow_backorder,weight";
      const before = (await medusa.get(path, { fields: view })).variant;
      await medusa.post(path, body);
      const after = (await medusa.get(path, { fields: view })).variant;
      return { ok: true, before, after };
    },
  );

  tool(
    "delete_variant",
    {
      title: "Delete variant",
      description:
        "DELETES one variant of a product. Irreversible – confirm with the user first. 'confirm' must equal the variant's SKU (or its title when it has no SKU). " +
        "By default its inventory item is deleted too (only when nothing is reserved).",
      inputSchema: {
        product_id: z.string(),
        variant_id: z.string(),
        confirm: z.string().describe("The variant's exact SKU, or title when it has no SKU"),
        delete_inventory_items: z.boolean().default(true),
      },
      annotations: { ...DESTRUCTIVE, idempotentHint: true },
    },
    async (args, extra) => {
      const path = `/admin/products/${args.product_id}/variants/${args.variant_id}`;
      const variant = (await medusa.get(path, { fields: "id,title,sku,*inventory_items" })).variant;
      const expected = variant.sku || variant.title;
      if (args.confirm !== expected) throw new Error(`confirm does not match – expected "${expected}".`);
      await confirm(extra, `Delete variant "${variant.title}"${variant.sku ? ` (${variant.sku})` : ""}? This cannot be undone.`);
      const inventoryItemIds: string[] = (variant.inventory_items ?? [])
        .map((item: any) => item.inventory_item_id)
        .filter(Boolean);
      await medusa.delete(path);
      return {
        ok: true,
        deleted_variant: { id: variant.id, title: variant.title, sku: variant.sku },
        inventory_items: args.delete_inventory_items
          ? await removeInventoryItems(inventoryItemIds)
          : inventoryItemIds.map((id) => ({ id, result: "kept" })),
      };
    },
  );

  tool(
    "set_variant_price",
    {
      title: "Set variant price",
      description:
        "Sets the base price (no price rules) of a variant in one currency. All other prices of the variant are preserved. " +
        "The amount is in major currency units (e.g. 49.99 = 49.99 EUR). For sale or customer-group prices use price lists.",
      inputSchema: {
        product_id: z.string(),
        variant_id: z.string(),
        currency_code: z.string().length(3).describe("E.g. eur, usd"),
        amount: z.number().nonnegative(),
      },
      annotations: UPDATE,
    },
    async (args) => {
      const currency = args.currency_code.toLowerCase();
      const path = `/admin/products/${args.product_id}/variants/${args.variant_id}`;
      const variant = (await medusa.get(path, { fields: "id,title,sku,*prices" })).variant;
      const prices: any[] = variant.prices ?? [];
      const isBase = (price: any) =>
        price.currency_code === currency && (!price.rules || !Object.keys(price.rules).length) && !price.min_quantity;
      const before = prices.find(isBase)?.amount;
      // Medusa replaces the whole prices array – send all existing prices (with ids), changing or adding just one.
      const next = prices.map((price) => ({
        id: price.id,
        currency_code: price.currency_code,
        amount: isBase(price) ? args.amount : price.amount,
        ...(price.min_quantity ? { min_quantity: price.min_quantity } : {}),
        ...(price.max_quantity ? { max_quantity: price.max_quantity } : {}),
        ...(price.rules && Object.keys(price.rules).length ? { rules: price.rules } : {}),
      }));
      if (before === undefined) next.push({ currency_code: currency, amount: args.amount } as any);
      await medusa.post(path, { prices: next });
      return {
        ok: true,
        variant: { id: variant.id, title: variant.title, sku: variant.sku },
        currency,
        before,
        after: args.amount,
      };
    },
  );
}
