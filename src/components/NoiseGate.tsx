import { Show } from "solid-js";

import { loginHref, signupHref } from "../lib/hosts";
import { currentHostname } from "../lib/runtime-url";

export default function NoiseGate(props: {
  message?: string | null;
  redirect: string;
  headingLevel?: 1 | 2;
}) {
  const host = () => currentHostname();
  return (
    <section class="noise-gate" aria-labelledby="noise-gate-title">
      <p class="noise-kicker caps">Members only</p>
      <Show
        when={(props.headingLevel ?? 2) === 1}
        fallback={<h2 id="noise-gate-title">Sign in to read Noise</h2>}
      >
        <h1 id="noise-gate-title">Sign in to read Noise</h1>
      </Show>
      <p class="noise-gate-copy">
        {props.message ||
          "Noise is for account members. Sign in to keep reading."}
      </p>
      <div class="noise-gate-actions">
        <a
          href={loginHref(props.redirect, host())}
          class="noise-button noise-button-primary caps"
        >
          Sign in
        </a>
        <a
          href={signupHref(props.redirect, host())}
          class="noise-button caps"
        >
          Create account
        </a>
      </div>
    </section>
  );
}
