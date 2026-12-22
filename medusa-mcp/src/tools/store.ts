import { cfgSummary } from "./summary.js";
import { RO, type ToolContext } from "./helpers.js";

/** Store overview used by get_store_info. Optional sections must not break older Medusa versions. */
export async function loadStoreInfo(ctx: ToolContext) {
  const { medusa, getStockLocations } = ctx;
  const optional = <T>(promise: Promise<T>) => promise.catch(() => undefined);

  const [stores, regions, channels, locations, shipping, profiles, returnReasons, refundReasons] = await Promise.all([
    optional(
      medusa.cachedGet("/admin/stores", {
        fields: "id,name,default_sales_channel_id,default_region_id,default_location_id,*supported_currencies.currency",
        limit: 5,
      }),
    ),
    medusa.cachedGet("/admin/regions", { fields: "id,name,currency_code,*countries", limit: 100 }),
    medusa.cachedGet("/admin/sales-channels", { fields: "id,name,is_disabled", limit: 100 }),
    getStockLocations(),
    optional(medusa.cachedGet("/admin/shipping-options", { fields: "id,name,price_type,*prices,*service_zone", limit: 100 })),
    optional(medusa.cachedGet("/admin/shipping-profiles", { fields: "id,name,type", limit: 100 })),
    optional(medusa.cachedGet("/admin/return-reasons", { fields: "id,value,label", limit: 100 })),
    optional(medusa.cachedGet("/admin/refund-reasons", { fields: "id,label", limit: 100 })),
  ]);

  const store = stores?.stores?.[0];
  return {
    server: cfgSummary(ctx.cfg),
    store: store
      ? {
          id: store.id,
          name: store.name,
          default_sales_channel_id: store.default_sales_channel_id,
          default_region_id: store.default_region_id,
          default_location_id: store.default_location_id,
          supported_currencies: (store.supported_currencies ?? []).map((entry: any) => entry.currency_code ?? entry.currency?.code),
        }
      : undefined,
    regions: (regions.regions ?? []).map((region: any) => ({
      id: region.id,
      name: region.name,
      currency: region.currency_code,
      countries: (region.countries ?? []).map((country: any) => country.iso_2),
    })),
    sales_channels: channels.sales_channels ?? [],
    stock_locations: locations.map((location) => ({
      id: location.id,
      name: location.name,
      city: location.address?.city,
      country: location.address?.country_code,
    })),
    shipping_options: shipping?.shipping_options?.map((option: any) => ({
      id: option.id,
      name: option.name,
      zone: option.service_zone?.name,
      price_type: option.price_type,
      prices: (option.prices ?? [])
        .filter((price: any) => !price.price_rules?.length)
        .map((price: any) => ({ currency: price.currency_code, amount: price.amount })),
    })),
    shipping_profiles: profiles?.shipping_profiles,
    return_reasons: returnReasons?.return_reasons,
    refund_reasons: refundReasons?.refund_reasons,
    tip: "Use these IDs in the product, order, inventory and promotion tools. For admin routes not covered by dedicated tools, use medusa_request.",
  };
}

export function registerStoreTools(ctx: ToolContext) {
  const { tool } = ctx;

  tool(
    "get_store_info",
    {
      title: "Store overview",
      description:
        "Returns the store record, regions (currencies), sales channels, stock locations, shipping options/profiles and return/refund reasons, " +
        "plus this MCP server's target and safety settings. A good first call to learn the IDs other tools need.",
      inputSchema: {},
      annotations: RO,
    },
    async () => loadStoreInfo(ctx),
  );
}
