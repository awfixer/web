// Client-safe shop DTOs. Medusa cart ids and customer ids never leave the
// server; the browser only receives the display shape below.

export interface ShopVariant {
  id: string;
  title: string;
  options: string[];
  amount: number | null;
  currencyCode: string;
  inventoryQuantity: number | null;
}

export interface ShopProduct {
  id: string;
  title: string;
  description: string | null;
  handle: string;
  thumbnail: string | null;
  images: string[];
  isTestItem: boolean;
  subscriptionTier: "base" | "pro" | "max" | null;
  variants: ShopVariant[];
}

export interface ShopCatalog {
  configured: boolean;
  products: ShopProduct[];
  error?: string;
}

export interface ShopProductResult {
  configured: boolean;
  product: ShopProduct | null;
  error?: string;
}

export interface ShopSearchHit {
  id: string;
  title: string;
  description: string | null;
  handle: string;
  thumbnail: string | null;
  categories: string[];
  labels: string[];
  optionValues: string[];
  isTestItem: boolean;
  amount: number | null;
  originalAmount: number | null;
  onSale: boolean;
  currencyCode: string;
}

export interface ShopSearchResult {
  configured: boolean;
  query: string;
  hits: ShopSearchHit[];
  count: number | null;
  error?: string;
}

export interface CartLine {
  id: string;
  title: string;
  variantTitle: string | null;
  thumbnail: string | null;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface CartView {
  items: CartLine[];
  itemCount: number;
  subtotal: number;
  total: number;
  currencyCode: string;
}
