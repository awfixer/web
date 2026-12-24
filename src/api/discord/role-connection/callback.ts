import * as Sentry from "@sentry/solid/solid2";
import type { APIHandler } from "filesystem-routing/api";

import {
  DISCORD_ROLE_STATE_COOKIE,
  discordTierFromRank,
} from "../../../lib/discord-role";
import { isLocalHostname } from "../../../lib/hosts";
import { loadSubscriptionOverviewForIdentity } from "../../../lib/medusa";
import {
  clearedStateCookieHeader,
  readCookie,
  requestIsSecure,
  verifyCallbackUri,
  verifyResultUrl,
  verifyStateCookieDomain,
} from "../../../lib/verify";
import {
  exchangeDiscordCode,
  getDiscordUser,
} from "../../../server/discord-api";
import {
  completeDiscordVerification,
  discordOAuthConfig,
  findLinkedIdentityByDiscordId,
} from "../../../server/discord-role";

// Discord's redirect URI: exchange the code, match the Discord user to the
// linked website account, compute subscription access, and push role
// connection metadata. Always redirects back to the verify page (never shows
// tokens or raw provider errors).
export const GET: APIHandler = async (event) => {
  const url = new URL(event.request.url);
  const hostname = url.hostname;
  const origin = url.origin;
  const secure = requestIsSecure(url) || !isLocalHostname(hostname);
  const domain = verifyStateCookieDomain(hostname);

  const redirectTo = (params: Record<string, string | undefined>) =>
    new Response(null, {
      status: 302,
      headers: {
        location: verifyResultUrl(hostname, origin, params),
        "cache-control": "no-store",
        "set-cookie": clearedStateCookieHeader(secure, domain),
      },
    });

  const providerError = url.searchParams.get("error");
  if (providerError) {
    return redirectTo({
      result: "error",
      code: providerError === "access_denied" ? "denied" : "oauth",
    });
  }

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const cookieState = readCookie(event.request, DISCORD_ROLE_STATE_COOKIE);
  if (!code || !state || !cookieState || cookieState !== state) {
    return redirectTo({ result: "error", code: "state" });
  }

  const config = discordOAuthConfig();
  if (!config) {
    return redirectTo({ result: "error", code: "not_configured" });
  }

  try {
    const tokens = await exchangeDiscordCode({
      code,
      redirectUri: verifyCallbackUri(hostname, origin),
      clientId: config.clientId,
      clientSecret: config.clientSecret,
    });
    const scopes = tokens.scope.split(/\s+/).filter(Boolean);
    if (!scopes.includes("role_connections.write")) {
      return redirectTo({ result: "error", code: "oauth" });
    }

    const discordUser = await getDiscordUser(tokens.accessToken);
    const identity = await findLinkedIdentityByDiscordId(discordUser.id);
    if (!identity) {
      return redirectTo({ result: "not_linked" });
    }

    const overview = await loadSubscriptionOverviewForIdentity({
      id: identity.userId,
      name: identity.name,
      email: identity.email,
    });
    if (!overview.configured) {
      return redirectTo({ result: "error", code: "not_configured" });
    }
    if (overview.error) {
      return redirectTo({ result: "error", code: "subscription_lookup" });
    }

    const completed = await completeDiscordVerification({
      discordId: discordUser.id,
      identity: {
        id: identity.userId,
        name: identity.name,
        email: identity.email,
      },
      tokens,
      overview,
    });
    if (!completed.ok) {
      return redirectTo({ result: "error", code: "sync" });
    }

    if (!completed.verified || completed.rank === 0) {
      return redirectTo({ result: "no_subscription" });
    }
    return redirectTo({
      result: "verified",
      tier: discordTierFromRank(completed.rank),
    });
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "discord-role", operation: "oauthCallback" },
    });
    console.error("[discord-role] OAuth callback failed", error);
    return redirectTo({ result: "error", code: "exchange" });
  }
};
