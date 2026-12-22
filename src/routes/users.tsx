import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { For, Loading } from "solid-js";

import { pageHead } from "../lib/meta";
import { prefetch, usersQuery } from "../lib/queries";
import AppLink from "../components/AppLink";
import { AppOutlet } from "../components/AppRouter";
import usersCss from "../styles/users.css?raw";
import RouteStyles from "../lib/route-styles";

// A layout route: TanStack's flat convention nests users.$id.tsx inside
// this component's <AppOutlet /> because their filenames share the `users`
// prefix.
export const Route = createFileRoute("/users")({
  loader: ({ context }) => prefetch(context.queryClient, usersQuery()),
  head: () =>
    pageHead(
      "Users - acw",
      "Demo user directory from the fullstack template.",
    ),
  component: UsersLayout,
});

function UsersLayout() {
  return (
    <main class="doc-page users-page">
      <RouteStyles id="users" css={usersCss} />
      <div class="doc-rail caps">
        <span>acw / users</span>
        <span>demo</span>
      </div>
      <article class="doc-article">
        <header class="doc-header">
          <p class="doc-kicker caps">Directory</p>
          <h1>Users</h1>
        </header>
        {/* Each data-dependent slot gets its own Loading boundary: under
            streaming SSR the shell flushes with the fallbacks, and each
            boundary's content flushes as its query settles — the nav after
            the (faster) users list, the outlet after the user detail. */}
        <Loading fallback={<p class="shop-status">Loading users…</p>}>
          <UsersNav />
        </Loading>
        <Loading fallback={<p class="shop-status">Loading user…</p>}>
          <AppOutlet />
        </Loading>
      </article>
    </main>
  );
}

function UsersNav() {
  const users = useQuery(usersQuery);

  return (
    <nav class="users-nav" aria-label="Users">
      <For each={users.data}>
        {(user) => (
          <AppLink to="/users/$id" params={{ id: user.id }}>
            {user.name}
          </AppLink>
        )}
      </For>
    </nav>
  );
}
