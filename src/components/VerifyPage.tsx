import { Match, Switch } from "solid-js";

import {
  DISCORD_JOIN_URL,
  dashHref,
  siteHref,
  verifyStartHref,
} from "../lib/hosts";
import {
  discordTierLabel,
} from "../lib/discord-role";
import { verifyErrorCode, verifyResultCode, verifyTierParam } from "../lib/verify";
import { currentHostname, currentPublicUrl } from "../lib/runtime-url";
import RouteStyles from "../lib/route-styles";
import verifyCss from "../styles/verify.css?raw";

function ErrorCopy(props: { code: string }) {
  const code = () => verifyErrorCode(props.code);
  return (
    <Switch>
      <Match when={code() === "state"}>
        <h1 id="verify-heading" class="verify-title">
          Verification expired
        </h1>
        <p class="verify-lede" role="alert">
          That verification attempt didn't match or took too long. Go back to
          Discord, open the Linked Role, and start again.
        </p>
      </Match>
      <Match when={code() === "denied"}>
        <h1 id="verify-heading" class="verify-title">
          Authorization cancelled
        </h1>
        <p class="verify-lede" role="alert">
          You didn't approve the Discord authorization. Try again when you're
          ready — nothing was changed.
        </p>
      </Match>
      <Match when={code() === "not_configured"}>
        <h1 id="verify-heading" class="verify-title">
          Verification isn't available yet
        </h1>
        <p class="verify-lede" role="alert">
          Discord verification isn't configured on the site right now. Try
          again later or open a support ticket if it keeps happening.
        </p>
      </Match>
      <Match when={code() === "subscription_lookup"}>
        <h1 id="verify-heading" class="verify-title">
          Couldn't check your subscription
        </h1>
        <p class="verify-lede" role="alert">
          The subscription service didn't answer. Try verification again in a
          moment; your Discord account was not changed.
        </p>
      </Match>
      <Match when={code() === "sync"}>
        <h1 id="verify-heading" class="verify-title">
          Discord didn't accept the update
        </h1>
        <p class="verify-lede" role="alert">
          Your account is linked, but Discord didn't accept the role update.
          Try again in a moment. If it keeps failing, reconnect in the Linked
          Roles menu in Discord.
        </p>
      </Match>
      <Match when={code() === "exchange"}>
        <h1 id="verify-heading" class="verify-title">
          Couldn't finish Discord sign-in
        </h1>
        <p class="verify-lede" role="alert">
          The Discord authorization couldn't be completed. Try again in a
          moment.
        </p>
      </Match>
      <Match when={true}>
        <h1 id="verify-heading" class="verify-title">
          Discord authorization failed
        </h1>
        <p class="verify-lede" role="alert">
          Discord didn't complete the authorization. Try again; nothing was
          changed.
        </p>
      </Match>
    </Switch>
  );
}

export default function VerifyPage(props: {
  result?: string;
  tier?: string;
  code?: string;
}) {
  const host = () => currentHostname();
  const result = () => verifyResultCode(props.result);
  const tier = () => verifyTierParam(props.tier);
  const search = () => {
    const href = currentPublicUrl();
    const index = href.indexOf("?");
    return index === -1 ? "" : href.slice(index);
  };
  const startHref = () => verifyStartHref(host(), search());

  return (
    <main class="verify-page">
      <RouteStyles id="verify" css={verifyCss} />
      <section class="verify-panel" aria-labelledby="verify-heading">
        <Switch>
          <Match when={result() === "verified"}>
            <p class="verify-kicker caps">Discord / verified</p>
            <h1 id="verify-heading" class="verify-title">
              You're verified
            </h1>
            <p class="verify-lede" role="status">
              Return to Discord. Your Verified role and the{" "}
              <strong>{discordTierLabel(tier())}</strong> role are on their way —
              Discord updates roles within a few seconds of this page.
            </p>
            <p class="verify-note">
              If the roles don't appear, open the Linked Role in Discord again
              or use Sync now on{" "}
              <a href={dashHref("/connections", host())}>Connections</a>.
            </p>
          </Match>

          <Match when={result() === "no_subscription"}>
            <p class="verify-kicker caps">Discord / no subscription</p>
            <h1 id="verify-heading" class="verify-title">
              No active subscription
            </h1>
            <p class="verify-lede" role="status">
              Your Discord account is linked to your acw.rest account, but
              there isn't an active Base, Pro, or Max subscription on it.
              Verified server access needs a paying subscription.
            </p>
            <p class="verify-note">
              Subscribe or resume a plan on{" "}
              <a href={dashHref("/subscriptions", host())}>Subscriptions</a> or
              in the <a href={siteHref("/things", host())}>shop</a>. Once a plan
              is active, Discord roles sync automatically within about fifteen
              minutes (or press Sync now on{" "}
              <a href={dashHref("/connections", host())}>Connections</a>).
            </p>
          </Match>

          <Match when={result() === "not_linked"}>
            <p class="verify-kicker caps">Discord / not linked</p>
            <h1 id="verify-heading" class="verify-title">
              Link Discord first
            </h1>
            <p class="verify-lede" role="status">
              This Discord account isn't linked to an acw.rest account yet.
              Sign in, connect the same Discord account on Connections, then
              continue verification again.
            </p>
            <div class="verify-actions">
              <a
                class="verify-button verify-button-primary"
                href={dashHref("/connections", host())}
              >
                Open Connections
              </a>
              <a class="verify-button" href={startHref()}>
                Continue with Discord
              </a>
            </div>
          </Match>

          <Match when={result() === "error"}>
            <p class="verify-kicker caps">Discord / error</p>
            <ErrorCopy code={props.code ?? ""} />
            <div class="verify-actions">
              <a
                class="verify-button verify-button-primary"
                href={startHref()}
              >
                Try again
              </a>
              <a class="verify-button" href={dashHref("/connections", host())}>
                Connections
              </a>
            </div>
          </Match>

          <Match when={!result()}>
            <p class="verify-kicker caps">Discord / verify</p>
            <h1 id="verify-heading" class="verify-title">
              Verify for the Discord server
            </h1>
            <p class="verify-lede">
              Server access is limited to paying acw.rest subscribers. You
              need an active Base, Pro, or Max plan and your Discord account
              linked to the same acw.rest account.
            </p>
            <ol class="verify-steps">
              <li>
                <div>
                  <p class="verify-step-title">Link Discord</p>
                  <p class="verify-step-copy">
                    Sign in at acw.rest and connect Discord on{" "}
                    <a href={dashHref("/connections", host())}>Connections</a>.
                  </p>
                </div>
              </li>
              <li>
                <div>
                  <p class="verify-step-title">Have an active subscription</p>
                  <p class="verify-step-copy">
                    Check or start a plan on{" "}
                    <a href={dashHref("/subscriptions", host())}>
                      Subscriptions
                    </a>
                    .
                  </p>
                </div>
              </li>
              <li>
                <div>
                  <p class="verify-step-title">Authorize verification</p>
                  <p class="verify-step-copy">
                    Continue to Discord and approve verification. Discord grants
                    your Verified and tier roles automatically.
                  </p>
                </div>
              </li>
            </ol>
            <div class="verify-actions">
              <a
                class="verify-button verify-button-primary"
                href={startHref()}
              >
                Continue with Discord
              </a>
            </div>
            <p class="verify-note">
              Not in the server yet?{" "}
              <a href={DISCORD_JOIN_URL}>Join the Discord server</a> first,
              then come back to a Linked Role.
            </p>
          </Match>
        </Switch>
      </section>
    </main>
  );
}
