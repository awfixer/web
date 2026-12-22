import { createFileRoute, redirect } from "@tanstack/solid-router";

import CartPage from "../components/CartPage";
import { pageHead } from "../lib/meta";
import { accountQuery, cartQuery, prefetch } from "../lib/queries";

export const Route = createFileRoute("/cart")({
  // A cart is account-scoped: without a Better Auth session the route never
  // renders or loads cart data, and goes straight to sign in.
  beforeLoad: async ({ context }) => {
    const account = await context.queryClient.ensureQueryData(accountQuery());
    if (!account) {
      throw redirect({
        to: "/login",
        search: { redirect: "/cart" },
      });
    }
  },
  loader: ({ context }) => {
    prefetch(context.queryClient, cartQuery());
  },
  head: () =>
    pageHead(
      "Cart - acw",
      "Your saved acw shop cart, tied to your account.",
    ),
  component: CartPage,
});
