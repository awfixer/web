import { For, Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import { siteHref } from "../lib/hosts";
import { accountQuery, botDashboardQuery } from "../lib/queries";
import { currentHostname } from "../lib/runtime-url";
import { syncBetterStackUser } from "../lib/betterstack";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import accountCss from "../styles/account.css?raw";

const SECTIONS = [
  {
    to: "/dash/shop",
    label: "Shop",
    copy: "Store credit, orders, addresses, payment methods, and gift cards.",
  },
  {
    to: "/dash/subscriptions",
    label: "Subscriptions",
    copy: "Base, Pro, and Max memberships paid with store credit or a saved card.",
  },
  {
    to: "/dash/connections",
    label: "Connections",
    copy: "Discord, Spotify, and GitHub links for Kingdombot.",
  },
  {
    to: "/dash/bot",
    label: "Bot",
    copy: "Kingdombot status, server membership, and now playing.",
  },
  {
    to: "/dash/notifications",
    label: "Notifications",
    copy: "Optional email updates for shop, pod, and newsletter.",
  },
  {
    to: "/dash/security",
    label: "Security",
    copy: "Profile, email, passkeys, password, and account deletion.",
  },
  {
    to: "/dash/developer",
    label: "Developer",
    copy: "API keys, JWTs, and one-time sign-in links.",
  },
] as const;

export default function DashOverviewPage() {
  const account = useQuery(accountQuery);
  const dashboard = useQuery(botDashboardQuery);
  syncBetterStackUser(() => account.data);
  const host = () => currentHostname();
  const bot = createMemo(() => dashboard.data);

  return (
    <main class="account-page">
      <RouteStyles id="account" css={accountCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">Dashboard</p>
        <h1>Overview</h1>
        <p class="shop-lede">
          Your acw account and Kingdombot in one place.
        </p>
      </header>

      <Show
        when={account.data}
        fallback={<p class="shop-status">Loading your account…</p>}
      >
        {(current) => (
          <>
            <section class="account-band" aria-labelledby="overview-account">
              <header class="account-band-head">
                <h2 id="overview-account">Account</h2>
              </header>
              <div class="account-layout">
                <section
                  class="account-panel account-panel-wide"
                  aria-labelledby="overview-identity"
                >
                  <header class="account-panel-head">
                    <h3 id="overview-identity">{current().name}</h3>
                    <span class="account-panel-badges">
                      <Show when={current().isAdmin}>
                        <span class="account-badge caps">Admin</span>
                      </Show>
                      <span
                        class={[
                          "account-badge",
                          "caps",
                          { "is-verified": current().emailVerified },
                        ]}
                      >
                        {current().emailVerified ? "Verified" : "Unverified"}
                      </span>
                    </span>
                  </header>
                  <p class="account-muted">
                    Signed in as {current().email}. Passkey step-up is active
                    for this session.
                  </p>
                </section>

                <For each={SECTIONS}>
                  {(section) => (
                    <section class="account-panel">
                      <header class="account-panel-head">
                        <h3>{section.label}</h3>
                      </header>
                      <p class="account-muted">{section.copy}</p>
                      <div class="dash-actions">
                        <AppLink to={section.to} class="account-button">
                          Open {section.label}
                        </AppLink>
                      </div>
                    </section>
                  )}
                </For>
              </div>
            </section>

            <section class="account-band" aria-labelledby="overview-bot">
              <header class="account-band-head">
                <h2 id="overview-bot">Kingdombot</h2>
              </header>
              <div class="account-layout">
                <section
                  class="account-panel account-panel-wide"
                  aria-labelledby="overview-bot-status"
                >
                  <header class="account-panel-head">
                    <h3 id="overview-bot-status">Bot snapshot</h3>
                    <span class="account-panel-badges">
                      <span
                        class={[
                          "account-badge",
                          "caps",
                          {
                            "is-verified":
                              bot()?.status?.gateway === "connected",
                          },
                        ]}
                      >
                        {bot()?.status
                          ? bot()?.status?.gateway === "connected"
                            ? "Gateway connected"
                            : `Gateway ${bot()?.status?.gateway}`
                          : "Status unavailable"}
                      </span>
                    </span>
                  </header>
                  <Show
                    when={bot()}
                    fallback={
                      <p class="account-muted">Loading bot snapshot…</p>
                    }
                  >
                    {(currentBot) => (
                      <>
                        <dl class="dash-status-list">
                          <div>
                            <dt class="caps">Discord</dt>
                            <dd>
                              {!currentBot().discordLinked
                                ? "Not connected"
                                : currentBot().memberState === "member"
                                  ? `Linked as ${currentBot().profile?.displayName ?? currentBot().profile?.username ?? currentBot().discordId} (server member)`
                                  : "Linked, not a server member"}
                            </dd>
                          </div>
                          <div>
                            <dt class="caps">Now playing</dt>
                            <dd>
                              {currentBot().nowPlaying
                                ? `${currentBot().nowPlaying!.name} — ${currentBot().nowPlaying!.artists.join(", ") || "Spotify"}`
                                : "Nothing playing"}
                            </dd>
                          </div>
                        </dl>
                        <div class="dash-actions">
                          <AppLink to="/dash/connections" class="account-button">
                            Connections
                          </AppLink>
                          <AppLink to="/dash/bot" class="account-button">
                            Bot
                          </AppLink>
                        </div>
                      </>
                    )}
                  </Show>
                </section>
              </div>
            </section>

            <section class="account-band" aria-labelledby="overview-site">
              <header class="account-band-head">
                <h2 id="overview-site">acw.rest</h2>
              </header>
              <div class="account-layout">
                <section class="account-panel account-panel-wide">
                  <p class="account-muted">
                    Support tickets and the cart stay on the main site.
                  </p>
                  <div class="dash-actions">
                    <a
                      href={siteHref("/support", host())}
                      class="account-button"
                    >
                      Open support
                    </a>
                    <a href={siteHref("/cart", host())} class="account-button">
                      Open cart
                    </a>
                    <a href={siteHref("/things", host())} class="account-button">
                      Browse shop
                    </a>
                  </div>
                </section>
              </div>
            </section>
          </>
        )}
      </Show>
    </main>
  );
}
