import { For, Show, createMemo, createSignal, onSettled } from "solid-js";
import { useQueryClient } from "@tanstack/solid-query";

import { authClient } from "../lib/auth-client";
import { authRedirectTarget, dashHref, siteHref } from "../lib/hosts";
import { checkPasswordBreached } from "../lib/hibp";
import { captureException, setSentryUser } from "../lib/sentry-client";
import { navItems } from "../lib/nav";
import { currentHostname } from "../lib/runtime-url";
import TurnstileWidget from "./TurnstileWidget";
import AppLink from "./AppLink";
import RouteStyles from "../lib/route-styles";
import authCss from "../styles/auth.css?raw";

type AuthMode = "login" | "signup";
type BreachState = "idle" | "checking" | "safe" | "compromised" | "unavailable";

function loginMethodLabel(method: string): string {
  if (method === "passkey") return "Passkey";
  if (method === "email") return "Email and password";
  return method.replaceAll("-", " ");
}

function breachErrorMessage(count: number): string {
  return `This password has appeared in ${count.toLocaleString()} data breach${count === 1 ? "" : "es"}. Choose a different password.`;
}

function AuthStar() {
  return (
    <svg
      class="auth-dial-star"
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M12 2v20M2 12h20M4.9 4.9l14.2 14.2M19.1 4.9 4.9 19.1"
        stroke="currentColor"
        stroke-width="1.6"
      />
    </svg>
  );
}

// The nav wheel, translated into a static poster: the site index arranged
// around a center mark. Pure CSS layout over the same navItems angle map.
function AuthWheel() {
  return (
    <aside class="auth-art" aria-hidden="true">
      <div class="auth-dial">
        <div class="auth-dial-ring" />
        <div class="auth-dial-wheel">
          <For each={navItems}>
            {(item) => (
              <span
                class="auth-dial-label caps"
                style={{ transform: `rotate(${item.slot}deg)` }}
              >
                {item.label}
              </span>
            )}
          </For>
        </div>
        <span class="auth-dial-dot" />
        <span class="auth-dial-core">
          <AuthStar />
        </span>
      </div>
      <div class="auth-dial-foot caps">
        <span>acw / radial index</span>
        <span>01 / {String(navItems.length).padStart(2, "0")}</span>
      </div>
    </aside>
  );
}

function SignupSuccess(props: { email: string; redirect?: string }) {
  const [state, setState] = createSignal<"idle" | "sending" | "sent" | "error">(
    "idle",
  );
  const [message, setMessage] = createSignal<string | null>(null);

  const verificationCallback = () =>
    props.redirect
      ? `/mfa?verified=1&redirect=${encodeURIComponent(props.redirect)}`
      : "/mfa?verified=1";

  async function resend() {
    if (state() === "sending") return;
    setState("sending");
    setMessage(null);
    try {
      const result = await authClient.sendVerificationEmail({
        email: props.email,
        callbackURL: verificationCallback(),
      });
      if (result.error) {
        setState("error");
        setMessage(
          result.error.message || "Could not resend the verification email.",
        );
        return;
      }
      setState("sent");
      setMessage("Sent. Check your inbox for the new link.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "signupResendVerification" },
      });
      setState("error");
      setMessage(
        "Could not resend the verification email. Check your connection and try again.",
      );
    }
  }

  return (
    <div class="auth-success" role="status">
      <p class="auth-kicker caps">Check your email</p>
      <h1 id="auth-title" class="auth-title">
        Verify your email
      </h1>
      <p class="auth-lede">
        Your acw account was created. We sent a verification link to{" "}
        <strong>{props.email}</strong> — click it to verify your email and set
        up the passkey required to finish.
      </p>
      <button
        type="button"
        class="auth-submit"
        onClick={resend}
        disabled={state() === "sending" || state() === "sent"}
      >
        {state() === "sending"
          ? "Sending…"
          : state() === "sent"
            ? "Verification email sent"
            : "Resend verification email"}
      </button>
      <Show when={message()}>
        {(text) => (
          <p
            class={state() === "error" ? "auth-error" : "auth-hint"}
            role={state() === "error" ? "alert" : "status"}
          >
            {text()}
          </p>
        )}
      </Show>
      <p class="auth-switch">
        Already verified?{" "}
        <AppLink
          to="/login"
          search={{
            redirect: props.redirect ?? dashHref("/", currentHostname()),
          }}
        >
          Sign in
        </AppLink>
      </p>
    </div>
  );
}

export default function AuthPage(props: { mode: AuthMode; redirect?: string }) {
  const queryClient = useQueryClient();
  const isSignup = createMemo(() => props.mode === "signup");
  const redirectTarget = () =>
    authRedirectTarget(props.redirect, currentHostname());
  const [pending, setPending] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [captchaUnavailable, setCaptchaUnavailable] = createSignal(false);
  const [signupEmail, setSignupEmail] = createSignal<string | null>(null);
  const [showPassword, setShowPassword] = createSignal(false);
  const [captchaToken, setCaptchaToken] = createSignal<string | null>(null);
  const [captchaResetKey, setCaptchaResetKey] = createSignal(0);
  const [lastLoginMethod, setLastLoginMethod] = createSignal<string | null>(
    null,
  );
  const [breachState, setBreachState] = createSignal<BreachState>("idle");
  const [breachCount, setBreachCount] = createSignal(0);
  const [breachCheckedPassword, setBreachCheckedPassword] = createSignal<
    string | null
  >(null);
  let breachRequest = 0;

  onSettled(() => {
    if (typeof document === "undefined") return;
    setLastLoginMethod(authClient.getLastUsedLoginMethod?.() ?? null);
  });

  function resetCaptcha() {
    setCaptchaToken(null);
    setCaptchaResetKey((key) => key + 1);
  }

  async function checkPassword(password: string): Promise<BreachState> {
    const request = ++breachRequest;
    setBreachState("checking");
    const result = await checkPasswordBreached(password);
    if (request !== breachRequest) return result.status;
    setBreachCheckedPassword(password);
    if (result.status === "compromised") {
      setBreachCount(result.count);
      setBreachState("compromised");
      return "compromised";
    }
    if (result.status === "safe") {
      setBreachCount(0);
      setBreachState("safe");
      return "safe";
    }
    setBreachState("unavailable");
    return "unavailable";
  }

  function handlePasswordBlur(value: string) {
    if (!isSignup() || value.length < 8) return;
    if (breachCheckedPassword() === value) return;
    void checkPassword(value);
  }

  function handlePasswordInput(value: string) {
    if (!isSignup()) return;
    if (value !== breachCheckedPassword()) {
      breachRequest += 1;
      setBreachState("idle");
      setBreachCount(0);
      setBreachCheckedPassword(null);
    }
  }

  async function passwordIsSafeForSignup(password: string): Promise<boolean> {
    if (password.length < 8) return true;
    if (breachCheckedPassword() === password) {
      return breachState() !== "compromised";
    }
    return (await checkPassword(password)) !== "compromised";
  }

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    if (pending()) return;

    const form = event.currentTarget as HTMLFormElement;
    const data = new FormData(form);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");
    const name = String(data.get("name") ?? "").trim();
    const token = captchaToken();

    if (!token) {
      // When the widget itself could not load it already explains that next
      // to the form; don't pile on an instruction the user can't follow.
      if (!captchaUnavailable()) {
        setError("Complete the verification check and try again.");
      }
      return;
    }

    setError(null);
    setPending(true);

    const redirect = redirectTarget();
    const mfaHref = redirect
      ? `/mfa?redirect=${encodeURIComponent(redirect)}`
      : "/mfa";
    const verificationHref = redirect
      ? `/mfa?verified=1&redirect=${encodeURIComponent(redirect)}`
      : "/mfa?verified=1";

    try {
      if (isSignup() && !(await passwordIsSafeForSignup(password))) {
        return;
      }
      const captchaOptions = {
        fetchOptions: {
          headers: {
            "x-captcha-response": token,
          },
        },
      };
      const result = isSignup()
        ? await authClient.signUp.email({
            name,
            email,
            password,
            callbackURL: verificationHref,
            ...captchaOptions,
          })
        : await authClient.signIn.email({
            email,
            password,
            callbackURL: mfaHref,
            ...captchaOptions,
          });

      if (result.error) {
        if (!isSignup() && result.error.status === 403) {
          setError(
            "Verify your email before signing in. We sent a fresh verification link if the account exists.",
          );
        } else {
          setError(
            result.error.message ||
              (isSignup()
                ? "Could not create the account. Try again."
                : "Could not sign in. Try again."),
          );
        }
        resetCaptcha();
        return;
      }

      if (isSignup()) {
        setCaptchaToken(null);
        setSignupEmail(email);
        return;
      }

      setCaptchaToken(null);
      setSentryUser({
        email,
        ...(name ? { username: name } : {}),
      });
      // The Better Auth session cookie is now set; drop stale account/cart
      // queries so the MFA gate reads the fresh session. Password sign-in is
      // only the first factor: /mfa now requires either setting up a first
      // passkey or verifying an existing one.
      queryClient.removeQueries({
        queryKey: ["account"],
        predicate: (query) => query.queryKey.length > 1,
      });
      await queryClient.invalidateQueries({
        queryKey: ["account"],
        exact: true,
      });
      queryClient.removeQueries({ queryKey: ["shop", "cart"] });
      window.location.assign(mfaHref);
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "submit" },
      });
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not reach the account service. Check your connection and try again.",
      );
      resetCaptcha();
    } finally {
      setPending(false);
    }
  }

  async function handlePasskeySignIn() {
    if (pending()) return;
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.passkey();
      if (result.error) {
        setError(
          result.error.message ||
            "Could not sign in with that passkey. Try your password instead.",
        );
        return;
      }
      if (result.data?.user) {
        setSentryUser({
          email: result.data.user.email,
          ...(result.data.user.name
            ? { username: result.data.user.name }
            : {}),
        });
      }
      queryClient.removeQueries({
        queryKey: ["account"],
        predicate: (query) => query.queryKey.length > 1,
      });
      await queryClient.invalidateQueries({
        queryKey: ["account"],
        exact: true,
      });
      queryClient.removeQueries({ queryKey: ["shop", "cart"] });
      const target = redirectTarget();
      if (target) {
        window.location.assign(target);
      } else {
        const dash = dashHref("/", currentHostname());
        window.location.assign(
          new URL(dash, window.location.origin).toString(),
        );
      }
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "passkeySignIn" },
      });
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not reach the passkey service. Try again.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <main
      class={["auth-page", { "is-signup": isSignup() }]}
      aria-labelledby="auth-title"
    >
      <RouteStyles id="auth" css={authCss} />
      <div class="auth-panel">
        <section class="auth-pane">
          <div class="auth-form-wrap">
            <Show when={signupEmail()}>
              {(email) => (
                <SignupSuccess
                  email={email()}
                  redirect={redirectTarget()}
                />
              )}
            </Show>
            <Show when={!signupEmail()}>
            <p class="auth-kicker caps">
              {isSignup() ? "Join acw" : "Welcome back"}
            </p>
            <h1 id="auth-title" class="auth-title">
              {isSignup() ? "Get started with acw" : "Sign in to acw"}
            </h1>
            <p class="auth-lede">
              {isSignup()
                ? "One account for the things I make."
                : "Pick up where you left off."}
            </p>

            <Show when={!isSignup() && lastLoginMethod()}>
              {(method) => (
                <p class="auth-hint auth-last-method">
                  Last sign-in:{" "}
                  <span class="caps">{loginMethodLabel(method())}</span>
                </p>
              )}
            </Show>

            <form
              class="auth-form"
              method="post"
              action={
                isSignup()
                  ? "/api/auth/sign-up/email"
                  : "/api/auth/sign-in/email"
              }
              aria-labelledby="auth-title"
              onSubmit={handleSubmit}
              onInput={() => {
                if (error()) setError(null);
              }}
            >
              <Show when={isSignup()}>
                <div class="auth-field">
                  <label class="auth-label" for="auth-name">
                    Name
                  </label>
                  <input
                    class="auth-input"
                    id="auth-name"
                    name="name"
                    type="text"
                    autocomplete="name"
                    autocapitalize="words"
                    placeholder="Ada Lovelace"
                    required
                    disabled={pending()}
                  />
                </div>
              </Show>

              <div class="auth-field">
                <label class="auth-label" for="auth-email">
                  Email
                </label>
                <input
                  class="auth-input"
                  id="auth-email"
                  name="email"
                  type="email"
                  autocomplete="username"
                  inputmode="email"
                  autocapitalize="none"
                  autocorrect="off"
                  spellcheck="false"
                  placeholder="you@example.com"
                  required
                  disabled={pending()}
                />
                <Show when={isSignup()}>
                  <span class="auth-hint">
                    Use a real inbox — disposable email addresses are blocked.
                  </span>
                </Show>
              </div>

              <div class="auth-field">
                <div class="auth-label-row">
                  <label class="auth-label" for="auth-password">
                    Password
                  </label>
                  <Show when={isSignup()}>
                    <span class="auth-hint" id="auth-password-hint">
                      8 characters minimum
                    </span>
                  </Show>
                </div>
                <div class="auth-password">
                  <input
                    class="auth-input"
                    id="auth-password"
                    name="password"
                    type={showPassword() ? "text" : "password"}
                    autocomplete={
                      isSignup() ? "new-password" : "current-password"
                    }
                    minlength={isSignup() ? 8 : undefined}
                    aria-describedby={
                      isSignup() ? "auth-password-hint" : undefined
                    }
                    placeholder={
                      isSignup() ? "Create a password" : "Your password"
                    }
                    required
                    disabled={pending()}
                    onInput={(event) =>
                      handlePasswordInput(event.currentTarget.value)
                    }
                    onBlur={(event) =>
                      handlePasswordBlur(event.currentTarget.value)
                    }
                  />
                  <button
                    class="auth-reveal caps"
                    type="button"
                    aria-pressed={showPassword() ? "true" : "false"}
                    aria-label={
                      showPassword() ? "Hide password" : "Show password"
                    }
                    disabled={pending()}
                    onClick={() => setShowPassword((visible) => !visible)}
                  >
                    {showPassword() ? "Hide" : "Show"}
                  </button>
                </div>
                <Show when={isSignup()}>
                  <p
                    class={
                      breachState() === "compromised"
                        ? "auth-error"
                        : "auth-hint"
                    }
                    role={
                      breachState() === "compromised" ? "alert" : "status"
                    }
                  >
                    {breachState() === "checking"
                      ? "Checking Have I Been Pwned…"
                      : breachState() === "safe"
                        ? "Not found in known data breaches."
                        : breachState() === "compromised"
                          ? breachErrorMessage(breachCount())
                          : breachState() === "unavailable"
                            ? "Breach check unavailable; the server will check when you submit."
                            : "Checked against Have I Been Pwned using k-anonymity — only a 5-character hash prefix leaves this device."}
                  </p>
                </Show>
              </div>

              <div class="auth-field">
                <span class="auth-label">Verification</span>
                <TurnstileWidget
                  action="auth"
                  resetKey={captchaResetKey()}
                  onToken={setCaptchaToken}
                  onUnavailable={setCaptchaUnavailable}
                />
              </div>

              <Show when={error()}>
                {(message) => (
                  <p class="auth-error" role="alert">
                    {message()}
                  </p>
                )}
              </Show>

              <button
                class="auth-submit"
                type="submit"
                disabled={pending()}
                aria-busy={pending() ? "true" : "false"}
              >
                <span>
                  {pending()
                    ? isSignup()
                      ? "Creating account…"
                      : "Signing in…"
                    : isSignup()
                      ? "Create account"
                      : "Sign in"}
                </span>
                <Show when={!isSignup() && lastLoginMethod() === "email"}>
                  <span class="auth-badge caps">Last used</span>
                </Show>
              </button>
            </form>

            <Show when={!isSignup()}>
              <div class="auth-actions">
                <button
                  type="button"
                  class="auth-submit auth-submit-secondary"
                  onClick={handlePasskeySignIn}
                  disabled={pending()}
                >
                  <span>Sign in with a passkey</span>
                  <Show when={lastLoginMethod() === "passkey"}>
                    <span class="auth-badge caps">Last used</span>
                  </Show>
                </button>
              </div>
              <p class="auth-hint auth-device-link">
                Signing in on another device?{" "}
                <AppLink to="/device">Enter a device code</AppLink>
              </p>
            </Show>

            <p class="auth-switch">
              {isSignup() ? "Already have an account? " : "New here? "}
              <Show
                when={isSignup()}
                fallback={
                  <AppLink to="/signup" search={{ redirect: redirectTarget() }}>
                    Create an account
                  </AppLink>
                }
              >
                <AppLink to="/login" search={{ redirect: redirectTarget() }}>
                  Sign in
                </AppLink>
              </Show>
            </p>
            <p class="auth-trust caps">
              Better Auth / Passkey MFA / Have I Been Pwned / Turnstile
            </p>
            </Show>
          </div>

          <footer class="auth-support">
            Need help with your account?{" "}
            <a
              href="https://x.com/awfixer"
              target="_blank"
              rel="noopener noreferrer"
            >
              Get in touch
              <span class="sr-only"> (opens in a new tab)</span>
            </a>
            {" / "}
            <a href={siteHref("/legal", currentHostname())}>Legal</a>
          </footer>
        </section>

        <AuthWheel />
      </div>
    </main>
  );
}
