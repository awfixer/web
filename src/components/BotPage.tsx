import { Show, createMemo } from "solid-js";
import { useQuery } from "@tanstack/solid-query";

import { dashHref } from "../lib/hosts";
import { botDashboardQuery } from "../lib/queries";
import { currentHostname } from "../lib/runtime-url";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import accountCss from "../styles/account.css?raw";

function formatUptime(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const days = Math.floor(seconds / 86_400);
  const hours = Math.floor((seconds % 86_400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = seconds % 60;
  return (
    [
      days > 0 ? `${days}d` : null,
      hours > 0 ? `${hours}h` : null,
      minutes > 0 ? `${minutes}m` : null,
      `${rest}s`,
    ]
      .filter(Boolean)
      .join(" ")
  );
}

function playbackMessage(state: string): string {
  switch (state) {
    case "nothing_playing":
      return "Nothing is playing on Spotify right now.";
    case "not_shareable":
      return "The current Spotify item can't be shared.";
    case "not_linked":
      return "Spotify isn't connected yet.";
    case "reauth_required":
      return "The Spotify connection expired. Reconnect it in Connections.";
    case "forbidden":
      return "Spotify refused the request (403). Check the app allowlist and Premium requirements.";
    case "quota_exceeded":
      return "Spotify's API quota is exhausted. Try again later.";
    default:
      return "Couldn't read Spotify playback right now.";
  }
}

export default function BotPage() {
  const dashboard = useQuery(botDashboardQuery);
  const host = () => currentHostname();
  const data = createMemo(() => dashboard.data);

  return (
    <main class="account-page">
      <RouteStyles id="account" css={accountCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">Dashboard / bot</p>
        <h1>Bot</h1>
        <p class="shop-lede">
          Kingdombot's runtime status, your Discord membership, and what's
          playing on Spotify.
        </p>
      </header>

      <Show
        when={data()}
        fallback={<p class="shop-status">Loading bot status…</p>}
      >
        {(current) => (
          <section class="account-band" aria-labelledby="bot-heading">
            <header class="account-band-head">
              <h2 id="bot-heading">Kingdombot</h2>
            </header>
            <div class="account-layout">
              <section
                class="account-panel"
                aria-labelledby="bot-status-heading"
              >
                <header class="account-panel-head">
                  <h3 id="bot-status-heading">Status</h3>
                  <span class="account-panel-badges">
                    <span
                      class={[
                        "account-badge",
                        "caps",
                        {
                          "is-verified":
                            current().status?.gateway === "connected",
                        },
                      ]}
                    >
                      {current().status
                        ? current().status?.gateway === "connected"
                          ? "Gateway connected"
                          : `Gateway ${current().status?.gateway}`
                        : "Unavailable"}
                    </span>
                  </span>
                </header>
                <Show
                  when={current().status}
                  fallback={
                    <p class="account-muted">
                      {current().error ??
                        "The bot API is not configured yet."}
                    </p>
                  }
                >
                  {(status) => (
                    <dl class="dash-status-list">
                      <div>
                        <dt class="caps">Uptime</dt>
                        <dd>{formatUptime(status().uptimeSeconds)}</dd>
                      </div>
                      <div>
                        <dt class="caps">Version</dt>
                        <dd class="dash-mono">{status().version}</dd>
                      </div>
                      <div>
                        <dt class="caps">Bot user</dt>
                        <dd>{status().username ?? "Not connected"}</dd>
                      </div>
                      <div>
                        <dt class="caps">Guilds</dt>
                        <dd>{status().guilds ?? "—"}</dd>
                      </div>
                      <div>
                        <dt class="caps">Server configured</dt>
                        <dd>{status().guildConfigured ? "Yes" : "No"}</dd>
                      </div>
                      <div>
                        <dt class="caps">Interactions</dt>
                        <dd>
                          {status().interactionsConfigured
                            ? "Configured"
                            : "Not configured"}
                        </dd>
                      </div>
                    </dl>
                  )}
                </Show>
              </section>

              <section
                class="account-panel"
                aria-labelledby="bot-membership-heading"
              >
                <header class="account-panel-head">
                  <h3 id="bot-membership-heading">Discord membership</h3>
                  <span class="account-panel-badges">
                    <span
                      class={[
                        "account-badge",
                        "caps",
                        {
                          "is-verified": current().memberState === "member",
                        },
                      ]}
                    >
                      {current().memberState === "member"
                        ? "Member"
                        : current().discordLinked
                          ? "Not verified"
                          : "Not linked"}
                    </span>
                  </span>
                </header>
                <Show
                  when={current().discordLinked}
                  fallback={
                    <>
                      <p class="account-muted">
                        Connect your Discord account to use bot features. You
                        must be a member of the Discord server.
                      </p>
                      <div class="dash-actions">
                        <AppLink
                          to="/dash/connections"
                          class="account-button account-button-primary"
                        >
                          Open connections
                        </AppLink>
                      </div>
                    </>
                  }
                >
                  <dl class="dash-status-list">
                    <div>
                      <dt class="caps">Discord user</dt>
                      <dd>
                        {current().profile?.displayName ??
                          current().profile?.username ??
                          "Linked"}
                      </dd>
                    </div>
                    <div>
                      <dt class="caps">User ID</dt>
                      <dd class="dash-mono">{current().discordId}</dd>
                    </div>
                    <div>
                      <dt class="caps">Server</dt>
                      <dd>
                        {current().memberState === "member"
                          ? "Member"
                          : current().memberState === "not_member"
                            ? "Not a member of the Discord server"
                            : current().memberState === "not_configured"
                              ? "Membership check is not configured"
                              : "Membership check failed"}
                      </dd>
                    </div>
                  </dl>
                  <div class="dash-actions">
                    <AppLink
                      to="/dash/connections"
                      class="account-button"
                    >
                      Manage connections
                    </AppLink>
                  </div>
                </Show>
              </section>

              <section
                class="account-panel account-panel-wide"
                aria-labelledby="bot-now-playing-heading"
              >
                <header class="account-panel-head">
                  <h3 id="bot-now-playing-heading">Spotify now playing</h3>
                </header>
                <Show
                  when={current().nowPlaying}
                  fallback={
                    <p class="account-muted">
                      {current().memberState !== "member" && current().discordLinked
                        ? "Join the Discord server and link Spotify to use /track, /album, and /artist."
                        : playbackMessage(current().playbackState)}
                    </p>
                  }
                >
                  {(track) => (
                    <div class="dash-now-playing">
                      <Show when={track().imageUrl}>
                        {(image) => (
                          <img
                            class="dash-cover"
                            src={image()}
                            alt=""
                            width="96"
                            height="96"
                            loading="lazy"
                          />
                        )}
                      </Show>
                      <div>
                        <p class="dash-now-title">
                          {track().url ? (
                            <a href={track().url!}>{track().name}</a>
                          ) : (
                            track().name
                          )}
                        </p>
                        <p class="account-muted">
                          {track().type === "episode"
                            ? "Podcast episode on Spotify"
                            : `${track().artists.join(", ") || "Unknown artist"}${track().album ? ` · ${track().album}` : ""}`}
                        </p>
                      </div>
                    </div>
                  )}
                </Show>
                <div class="dash-actions">
                  {/* Same-origin on dash.acw.rest: keep this in the SPA (like
                      the membership panel) instead of a full reload. */}
                  <AppLink
                    to={dashHref("/connections", host())}
                    class="account-button"
                  >
                    Manage Spotify
                  </AppLink>
                </div>
              </section>

              <section
                class="account-panel account-panel-wide"
                aria-labelledby="bot-commands-heading"
              >
                <header class="account-panel-head">
                  <h3 id="bot-commands-heading">Commands</h3>
                </header>
                <ul class="dash-command-list">
                  <li>
                    <code>/track</code>
                    <span>Share what you're listening to on Spotify.</span>
                  </li>
                  <li>
                    <code>/album</code>
                    <span>Share the current album.</span>
                  </li>
                  <li>
                    <code>/artist</code>
                    <span>Share the first artist of the current track.</span>
                  </li>
                  <li>
                    <code>/status</code>
                    <span>Show Kingdombot runtime status.</span>
                  </li>
                  <li>
                    <code>/ping</code>
                    <span>Check whether Kingdombot is online.</span>
                  </li>
                </ul>
              </section>
            </div>
          </section>
        )}
      </Show>
    </main>
  );
}
