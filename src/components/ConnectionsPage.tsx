import { For, Show, createMemo, createSignal } from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";

import { authClient } from "../lib/auth-client";
import {
  startBotLink,
  unlinkBotLink,
  type BotDashboard,
} from "../lib/bot";
import { errorText } from "../lib/errors";
import { dashRedirectUrl } from "../lib/hosts";
import { botDashboardQuery } from "../lib/queries";
import { currentHostname } from "../lib/runtime-url";
import { captureException } from "../lib/betterstack-client";
import RouteStyles from "../lib/route-styles";
import accountCss from "../styles/account.css?raw";

const PROVIDER_ERRORS: Record<string, string> = {
  cancelled: "The connection was cancelled.",
  expired: "The connection expired. Try again.",
  not_configured: "That provider isn't configured on the bot yet.",
  forbidden:
    "Spotify refused the request (403). Check the app's allowlist, the app owner's Spotify Premium, and the granted scope.",
  quota_exceeded:
    "Spotify's API quota is exhausted. Try again later.",
  unauthorized: "The provider rejected the authorization. Try again.",
  failed: "Could not connect that account. Try again.",
};
function membershipLabel(state: BotDashboard["memberState"]): string {
  switch (state) {
    case "member":
      return "In the Discord server";
    case "not_member":
      return "Not in the Discord server";
    case "not_configured":
      return "Membership check unavailable";
    case "failed":
      return "Membership check failed";
    default:
      return "Discord not linked";
  }
}

export default function ConnectionsPage(props: {
  linked?: string;
  error?: string;
}) {
  const queryClient = useQueryClient();
  const dashboard = useQuery(botDashboardQuery);
  const [discordPending, setDiscordPending] = createSignal(false);
  const [discordError, setDiscordError] = createSignal<string | null>(null);
  const [unlinkDiscordPending, setUnlinkDiscordPending] = createSignal(false);
  const host = () => currentHostname();

  const data = createMemo(() => dashboard.data);
  const canUseBot = () =>
    Boolean(data()?.discordLinked) && data()?.memberState === "member";

  const connectMutation = useMutation(() => ({
    mutationFn: async (provider: string) => startBotLink(provider),
    onSuccess: (result) => {
      window.location.assign(result.authorizeUrl);
    },
  }));

  const unlinkMutation = useMutation(() => ({
    mutationFn: async (provider: string) => unlinkBotLink(provider),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: botDashboardQuery().queryKey,
      });
    },
  }));

  async function connectDiscord() {
    if (discordPending()) return;
    setDiscordPending(true);
    setDiscordError(null);
    try {
      const returnUrl = dashRedirectUrl("/connections", host());
      const result = await authClient.linkSocial({
        provider: "discord",
        callbackURL: returnUrl,
      });
      if (result.error) {
        setDiscordError(
          errorText(result.error, "Could not start Discord linking."),
        );
        return;
      }
      const url =
        result.data && typeof result.data === "object" && "url" in result.data
          ? (result.data as { url?: unknown }).url
          : undefined;
      if (typeof url === "string" && url) {
        window.location.assign(url);
      }
    } catch (cause) {
      captureException(cause, {
        tags: { area: "bot", operation: "linkDiscord" },
      });
      setDiscordError("Could not start Discord linking. Try again.");
    } finally {
      setDiscordPending(false);
    }
  }

  async function disconnectDiscord() {
    if (unlinkDiscordPending()) return;
    setUnlinkDiscordPending(true);
    setDiscordError(null);
    try {
      const listed = await authClient.listAccounts();
      if (listed.error) {
        setDiscordError(
          errorText(listed.error, "Could not disconnect Discord."),
        );
        return;
      }
      const accounts = Array.isArray(listed.data) ? listed.data : [];
      const discord = accounts.find((item) => item.providerId === "discord");
      if (discord) {
        const result = await authClient.unlinkAccount({
          accountId: discord.id,
        });
        if (result.error) {
          setDiscordError(
            errorText(result.error, "Could not disconnect Discord."),
          );
          return;
        }
      }
      await queryClient.invalidateQueries({
        queryKey: botDashboardQuery().queryKey,
      });
    } catch (cause) {
      captureException(cause, {
        tags: { area: "bot", operation: "unlinkDiscord" },
      });
      setDiscordError("Could not disconnect Discord. Try again.");
    } finally {
      setUnlinkDiscordPending(false);
    }
  }

  const linkedNotice = createMemo(() => {
    if (!props.linked) return null;
    const provider = data()?.providers.find((item) => item.id === props.linked);
    return `${provider?.label ?? props.linked} connected.`;
  });

  const errorNotice = createMemo(() => {
    if (!props.error) return null;
    return PROVIDER_ERRORS[props.error] ?? "Could not connect that account.";
  });

  return (
    <main class="account-page">
      <RouteStyles id="account" css={accountCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">Dashboard / connections</p>
        <h1>Connections</h1>
        <p class="shop-lede">
          Link Discord to your acw account, then connect Spotify and GitHub for
          Kingdombot. Bot features require a Discord account in the server.
        </p>
      </header>

      <Show when={linkedNotice()}>
        {(message) => (
          <p class="account-alert" role="status">
            {message()}
          </p>
        )}
      </Show>
      <Show when={errorNotice()}>
        {(message) => (
          <p class="account-alert account-alert-error" role="alert">
            {message()}
          </p>
        )}
      </Show>

      <Show
        when={data()}
        fallback={<p class="shop-status">Loading your connections…</p>}
      >
        {(current) => (
          <section class="account-band" aria-labelledby="connections-heading">
            <header class="account-band-head">
              <h2 id="connections-heading">Linked accounts</h2>
            </header>
            <div class="account-layout">
              <Show when={current().error}>
                {(message) => (
                  <p
                    class="account-panel account-panel-wide shop-error"
                    role="alert"
                  >
                    {message()}
                  </p>
                )}
              </Show>

              <section
                class="account-panel account-panel-wide"
                aria-labelledby="connection-discord"
              >
                <header class="account-panel-head">
                  <h3 id="connection-discord">Discord</h3>
                  <span class="account-panel-badges">
                    <span
                      class={[
                        "account-badge",
                        "caps",
                        { "is-verified": current().discordLinked },
                      ]}
                    >
                      {current().discordLinked ? "Connected" : "Not connected"}
                    </span>
                  </span>
                </header>
                <p class="account-muted">
                  Discord is the identity Kingdombot uses. Link the same
                  Discord account you use in the server; bot commands and
                  dashboard features only work for server members.
                </p>

                <Show
                  when={current().discordLinked}
                  fallback={
                    <div class="dash-actions">
                      <button
                        type="button"
                        class="account-button account-button-primary"
                        onClick={connectDiscord}
                        disabled={discordPending()}
                      >
                        {discordPending()
                          ? "Opening Discord…"
                          : "Connect Discord"}
                      </button>
                    </div>
                  }
                >
                  <dl class="dash-status-list">
                    <div>
                      <dt class="caps">Discord user</dt>
                      <dd>
                        {current().profile?.displayName ??
                          current().profile?.username ??
                          current().discordId}
                      </dd>
                    </div>
                    <div>
                      <dt class="caps">User ID</dt>
                      <dd class="dash-mono">{current().discordId}</dd>
                    </div>
                    <div>
                      <dt class="caps">Server membership</dt>
                      <dd
                        class={
                          current().memberState === "member"
                            ? "dash-ok"
                            : "dash-warn"
                        }
                      >
                        {membershipLabel(current().memberState)}
                      </dd>
                    </div>
                  </dl>
                  <div class="dash-actions">
                    <button
                      type="button"
                      class="account-button"
                      onClick={disconnectDiscord}
                      disabled={unlinkDiscordPending()}
                    >
                      {unlinkDiscordPending()
                        ? "Disconnecting…"
                        : "Disconnect Discord"}
                    </button>
                  </div>
                </Show>

                <Show when={discordError()}>
                  {(message) => (
                    <p class="shop-error" role="alert">
                      {message()}
                    </p>
                  )}
                </Show>
              </section>

              <For each={current().providers}>
                {(provider) => (
                  <section
                    class="account-panel"
                    aria-labelledby={`connection-${provider.id}`}
                  >
                    <header class="account-panel-head">
                      <h3 id={`connection-${provider.id}`}>
                        {provider.label}
                      </h3>
                      <span class="account-panel-badges">
                        <span
                          class={[
                            "account-badge",
                            "caps",
                            { "is-verified": provider.connected },
                          ]}
                        >
                          {provider.connected ? "Connected" : "Not connected"}
                        </span>
                      </span>
                    </header>
                    <p class="account-muted">{provider.description}</p>
                    <Show when={provider.connected}>
                      <p class="account-muted">
                        Linked as{" "}
                        <strong>
                          {provider.displayName ?? "linked account"}
                        </strong>
                        .
                      </p>
                    </Show>
                    <Show when={!provider.configured}>
                      <p class="account-muted">
                        This provider isn't configured on the bot yet.
                      </p>
                    </Show>
                    <Show when={!canUseBot()}>
                      <p class="account-muted">
                        {current().discordLinked
                          ? "You need to be a member of the Discord server to use bot features."
                          : "Connect Discord first."}
                      </p>
                    </Show>
                    <Show when={provider.configured && canUseBot()}>
                      <div class="dash-actions">
                        {/* `variables` is the provider of the in-flight (or
                            last-failed) mutation, so one shared mutation
                            never flips every panel's pending state. */}
                        <Show
                          when={provider.connected}
                          fallback={
                            <button
                              type="button"
                              class="account-button account-button-primary"
                              onClick={() => connectMutation.mutate(provider.id)}
                              disabled={
                                connectMutation.isPending &&
                                connectMutation.variables !== provider.id
                              }
                            >
                              {connectMutation.isPending &&
                              connectMutation.variables === provider.id
                                ? "Opening…"
                                : `Connect ${provider.label}`}
                            </button>
                          }
                        >
                          <button
                            type="button"
                            class="account-button"
                            onClick={() => connectMutation.mutate(provider.id)}
                            disabled={
                              connectMutation.isPending &&
                              connectMutation.variables !== provider.id
                            }
                          >
                            {connectMutation.isPending &&
                            connectMutation.variables === provider.id
                              ? "Opening…"
                              : "Reconnect"}
                          </button>
                          <button
                            type="button"
                            class="account-button"
                            onClick={() => unlinkMutation.mutate(provider.id)}
                            disabled={
                              unlinkMutation.isPending &&
                              unlinkMutation.variables !== provider.id
                            }
                          >
                            {unlinkMutation.isPending &&
                            unlinkMutation.variables === provider.id
                              ? "Disconnecting…"
                              : "Disconnect"}
                          </button>
                        </Show>
                      </div>
                    </Show>
                    <Show
                      when={
                        connectMutation.error &&
                        connectMutation.variables === provider.id
                      }
                    >
                      {(error) => (
                        <p class="shop-error" role="alert">
                          {errorText(
                            error(),
                            "Could not start the connection.",
                          )}
                        </p>
                      )}
                    </Show>
                    <Show
                      when={
                        unlinkMutation.error &&
                        unlinkMutation.variables === provider.id
                      }
                    >
                      {(error) => (
                        <p class="shop-error" role="alert">
                          {errorText(
                            error(),
                            "Could not disconnect that account.",
                          )}
                        </p>
                      )}
                    </Show>
                  </section>
                )}
              </For>
            </div>
          </section>
        )}
      </Show>
    </main>
  );
}
