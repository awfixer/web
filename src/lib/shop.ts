import { GET } from "@solidjs/web/server-functions";

import { requireAccount } from "../server/account";
import { inputString } from "./inputs";
import {
  addAccountCartItem,
  loadCartForAccount,
  loadShopCatalog,
  loadShopProduct,
  removeAccountCartItem,
  searchShopProducts as searchShopProductsImpl,
  updateAccountCartItem,
} from "./medusa";
import type {
  CartView,
  ShopCatalog,
  ShopProductResult,
  ShopSearchResult,
} from "./shop-types";

export const getShopCatalog = GET(async (): Promise<ShopCatalog> => {
  "use server";
  return loadShopCatalog();
});

export const getShopProduct = GET(
  async (handle: unknown): Promise<ShopProductResult> => {
    "use server";
    return loadShopProduct(inputString(handle));
  },
);

export const searchShopProducts = GET(
  async (input: {
    query: string;
    limit?: number;
  }): Promise<ShopSearchResult> => {
    "use server";
    return searchShopProductsImpl(input);
  },
);

// Every cart operation requires the Better Auth session and resolves the cart
// id from the account_cart table for that user. No cart id is accepted from
// the client, and an unauthenticated caller never receives cart data.
export const getCart = GET(async (): Promise<CartView | null> => {
  "use server";
  const account = await requireAccount();
  return loadCartForAccount(account);
});

export async function addToCart(input: {
  variantId: string;
  quantity: number;
}): Promise<CartView> {
  "use server";
  const account = await requireAccount();
  return addAccountCartItem(
    account,
    inputString(input?.variantId),
    input?.quantity,
  );
}

export async function updateCartItem(input: {
  itemId: string;
  quantity: number;
}): Promise<CartView> {
  "use server";
  const account = await requireAccount();
  return updateAccountCartItem(
    account,
    inputString(input?.itemId),
    input?.quantity,
  );
}

export async function removeCartItem(itemId: string): Promise<CartView> {
  "use server";
  const account = await requireAccount();
  return removeAccountCartItem(account, inputString(itemId));
}
