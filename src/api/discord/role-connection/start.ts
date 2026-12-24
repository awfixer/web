import type { APIHandler } from "filesystem-routing/api";

import { isLocalHostname } from "../../../lib/hosts";
import {
  randomStateToken,
  requestIsSecure,
  stateCookieHeader,
  verifyCallbackUri,
  verifyResultUrl,
  verifyStateCookieDomain,
} from "../../../lib/verify";
import { buildDiscordAuthorizeUrl } from "../../../server/discord-api";
import { discordOAuthConfig } from "../../../server/discord-role";

// GET /start (verify.acw.rest) or /verify/start (localhost): create a signed
// state cookie and send the browser to Discord's OAuth consent screen.
export const GET: APIHandler = (event) => {
  const url = new URL(event.request.url);
  const hostname = url.hostname;
  const origin = url.origin;

  const config = discordOAuthConfig();
  if (!config) {
    return new Response(null, {
      status: 302,
      headers: {
        location: verifyResultUrl(hostname, origin, {
          result: "error",
          code: "not_configured",
        }),
        "cache-control": "no-store",
      },
    });
  }

  const state = randomStateToken();
  const redirectUri = verifyCallbackUri(hostname, origin);
  const location = buildDiscordAuthorizeUrl({
    clientId: config.clientId,
    redirectUri,
    state,
  });
  const secure = requestIsSecure(url) || !isLocalHostname(hostname);
  const domain = verifyStateCookieDomain(hostname);

  return new Response(null, {
    status: 302,
    headers: {
      location,
      "cache-control": "no-store",
      "set-cookie": stateCookieHeader({ value: state, secure, domain }),
    },
  });
};
