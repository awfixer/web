import { Show } from "solid-js";
import AppLink from "./AppLink";


export default function NoiseGate(props: {
  message?: string | null;
  redirect: string;
  headingLevel?: 1 | 2;
}) {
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
        <AppLink
          to="/login"
          search={{ redirect: props.redirect }}
          class="noise-button noise-button-primary caps"
        >
          Sign in
        </AppLink>
        <AppLink
          to="/signup"
          search={{ redirect: props.redirect }}
          class="noise-button caps"
        >
          Create account
        </AppLink>
      </div>
    </section>
  );
}
