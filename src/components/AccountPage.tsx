import { Loading, Show, createMemo, createSignal } from "solid-js";
import { useMutation, useQuery, useQueryClient } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";

import { authClient } from "../lib/auth-client";
import { dashRedirectUrl, loginHref, siteHref } from "../lib/hosts";
import {
  defaultNotificationPreferences,
  updateNotificationPreferences,
  type NotificationPreferences,
} from "../lib/notifications";
import {
  accountQuery,
  notificationPreferencesQuery,
} from "../lib/queries";
import { currentHostname, currentPublicUrl } from "../lib/runtime-url";
import { captureException } from "../lib/sentry-client";
import { syncSentryUser } from "../lib/sentry";
import RouteStyles from "../lib/route-styles";
import AdminPanel from "./account/AdminPanel";
import AddressesPanel from "./account/AddressesPanel";
import DeveloperPanel from "./account/DeveloperPanel";
import GiftCardsPanel from "./account/GiftCardsPanel";
import OneTimeTokenPanel from "./account/OneTimeTokenPanel";
import OrdersPanel from "./account/OrdersPanel";
import PasskeysPanel from "./account/PasskeysPanel";
import PaymentMethodsPanel from "./account/PaymentMethodsPanel";
import StoreCreditPanel from "./account/StoreCreditPanel";
import SubscriptionsPanel from "./account/SubscriptionsPanel";
import accountCss from "../styles/account.css?raw";

function VerificationBanner(props: {
  email: string;
  verified: boolean;
}) {
  const [state, setState] = createSignal<"idle" | "sending" | "sent" | "error">(
    "idle",
  );
  const [message, setMessage] = createSignal<string | null>(null);

  async function resend() {
    if (state() === "sending") return;
    setState("sending");
    setMessage(null);
    try {
      const result = await authClient.sendVerificationEmail({
        email: props.email,
        callbackURL: "/mfa?verified=1",
      });
      if (result.error) {
        setState("error");
        setMessage(
          result.error.message ||
            "Could not send the verification email. Try again.",
        );
        return;
      }
      setState("sent");
      setMessage("Sent. Check your inbox for a fresh verification link.");
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "resendVerification" },
      });
      setState("error");
      setMessage(
        "Could not resend the verification email. Check your connection and try again.",
      );
    }
  }

  return (
    <div class="account-notice">
      <div>
        <p class="account-notice-title">Verify your email</p>
        <p class="account-notice-copy">
          We sent a verification link to <strong>{props.email}</strong>. Verify
          it to finish setting up your account.
        </p>
      </div>
      <button
        type="button"
        class="account-button"
        onClick={resend}
        disabled={state() === "sending" || state() === "sent" || props.verified}
      >
        {state() === "sending"
          ? "Sending…"
          : state() === "sent"
            ? "Verification sent"
            : "Resend verification email"}
      </button>
      <Show when={message()}>
        {(text) => (
          <p
            class={state() === "error" ? "shop-error" : "account-muted"}
            role={state() === "error" ? "alert" : "status"}
          >
            {text()}
          </p>
        )}
      </Show>
    </div>
  );
}

function NotificationForm(props: { preferences: NotificationPreferences }) {
  const queryClient = useQueryClient();
  const save = useMutation(() => ({
    mutationFn: (input: NotificationPreferences) =>
      updateNotificationPreferences(input),
    onSuccess: (next) => {
      queryClient.setQueryData(notificationPreferencesQuery().queryKey, next);
    },
  }));

  const errorMessage = createMemo(() => {
    const error = save.error;
    if (!error) return null;
    return error instanceof Error ? error.message : String(error);
  });

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    const data = new FormData(event.currentTarget as HTMLFormElement);
    save.mutate({
      productUpdates: data.get("productUpdates") === "on",
      newsletter: data.get("newsletter") === "on",
      podUpdates: data.get("podUpdates") === "on",
    });
  }

  return (
    <form class="account-form" onSubmit={handleSubmit}>
      <label class="account-toggle">
        <input
          type="checkbox"
          name="productUpdates"
          checked={props.preferences.productUpdates}
          disabled={save.isPending}
        />
        <span>
          <span class="account-toggle-title">Shop updates</span>
          <span class="account-toggle-copy">
            New products, restocks, and occasional notes from the shop.
          </span>
        </span>
      </label>
      <label class="account-toggle">
        <input
          type="checkbox"
          name="podUpdates"
          checked={props.preferences.podUpdates}
          disabled={save.isPending}
        />
        <span>
          <span class="account-toggle-title">The Podcast</span>
          <span class="account-toggle-copy">
            New episodes, transcripts, and corrections from [the podcast]. Low
            volume.
          </span>
        </span>
      </label>
      <label class="account-toggle">
        <input
          type="checkbox"
          name="newsletter"
          checked={props.preferences.newsletter}
          disabled={save.isPending}
        />
        <span>
          <span class="account-toggle-title">Newsletter</span>
          <span class="account-toggle-copy">
            Occasional dispatches from acw. Low volume.
          </span>
        </span>
      </label>

      <div class="account-form-foot">
        <button
          type="submit"
          class="account-button account-button-primary"
          disabled={save.isPending}
        >
          {save.isPending ? "Saving…" : "Save notifications"}
        </button>
        <Show when={save.isSuccess}>
          <span class="account-muted" role="status">
            Saved.
          </span>
        </Show>
        <Show when={errorMessage()}>
          {(message) => (
            <span class="shop-error" role="alert">
              {message()}
            </span>
          )}
        </Show>
      </div>
    </form>
  );
}

export type AccountSection =
  | "shop"
  | "notifications"
  | "security"
  | "developer"
  | "admin";

function AccountContent(props: {
  verified?: string;
  error?: string;
  emailChanged?: string;
  paymentSetupType?: string;
  paymentSetupStatus?: string;
  section?: AccountSection;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const account = useQuery(accountQuery);
  const preferences = useQuery(notificationPreferencesQuery);
  syncSentryUser(() => account.data);
  const section = () => props.section;
  const show = (target: AccountSection) =>
    !section() || section() === target;
  const host = () => currentHostname();

  const [emailChangeSent, setEmailChangeSent] = createSignal<string | null>(
    null,
  );
  const [signOutPending, setSignOutPending] = createSignal(false);
  const [signOutError, setSignOutError] = createSignal<string | null>(null);
  const [deletePending, setDeletePending] = createSignal(false);
  const [deleteError, setDeleteError] = createSignal<string | null>(null);

  const updateName = useMutation(() => ({
    mutationFn: async (name: string) => {
      const result = await authClient.updateUser({ name });
      if (result.error) {
        throw new Error(result.error.message || "Could not update your name.");
      }
      return name;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["account"],
        exact: true,
      });
    },
  }));

  const changeEmail = useMutation(() => ({
    mutationFn: async (newEmail: string) => {
      const result = await authClient.changeEmail({
        newEmail,
        callbackURL: `${dashRedirectUrl("/security", host())}?emailChanged=1`,
      });
      if (result.error) {
        throw new Error(result.error.message || "Could not change your email.");
      }
      return newEmail;
    },
    onSuccess: (newEmail) => {
      setEmailChangeSent(newEmail);
    },
  }));

  const changePassword = useMutation(() => ({
    mutationFn: async (input: {
      currentPassword: string;
      newPassword: string;
    }) => {
      const result = await authClient.changePassword({
        currentPassword: input.currentPassword,
        newPassword: input.newPassword,
        revokeOtherSessions: true,
      });
      if (result.error) {
        throw new Error(
          result.error.message || "Could not change your password.",
        );
      }
    },
  }));

  const nameError = createMemo(() => {
    const error = updateName.error;
    return error instanceof Error ? error.message : null;
  });
  const emailError = createMemo(() => {
    const error = changeEmail.error;
    return error instanceof Error ? error.message : null;
  });
  const passwordError = createMemo(() => {
    const error = changePassword.error;
    return error instanceof Error ? error.message : null;
  });

  const verificationError = createMemo(() => {
    if (!props.error) return null;
    if (props.error === "invalid_token" || props.error === "token_expired") {
      return "That verification link is invalid or expired. Resend a fresh one below.";
    }
    return "We could not verify that link. Try signing in or resend the email below.";
  });

  async function signOut() {
    if (signOutPending()) return;
    setSignOutPending(true);
    setSignOutError(null);
    try {
      await authClient.signOut();
      queryClient.removeQueries({ queryKey: ["account"] });
      queryClient.setQueryData(accountQuery().queryKey, null);
      queryClient.removeQueries({ queryKey: ["shop", "cart"] });
      if (typeof window !== "undefined") {
        window.location.assign(siteHref("/", host()));
      } else {
        navigate({ to: "/" });
      }
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "signOut" },
      });
      setSignOutError("Signing out failed. Try again.");
    } finally {
      setSignOutPending(false);
    }
  }

  async function deleteAccount(event: SubmitEvent) {
    event.preventDefault();
    if (deletePending()) return;
    setDeleteError(null);
    const data = new FormData(event.currentTarget as HTMLFormElement);
    const password = String(data.get("password") ?? "");
    const confirmed = data.get("confirmDelete") === "on";
    if (!password || !confirmed) {
      setDeleteError("Enter your password and confirm the deletion.");
      return;
    }
    setDeletePending(true);
    try {
      const result = await authClient.deleteUser({ password });
      if (result.error) {
        setDeleteError(
          result.error.message || "Could not delete your account.",
        );
        return;
      }
      queryClient.clear();
      if (typeof window !== "undefined") {
        window.location.assign(siteHref("/", host()));
      } else {
        navigate({ to: "/" });
      }
    } catch (cause) {
      captureException(cause, {
        tags: { area: "auth", operation: "deleteAccount" },
      });
      setDeleteError(
        "Could not delete the account. Check your connection and try again.",
      );
    } finally {
      setDeletePending(false);
    }
  }

  return (
    <Show
      when={account.data}
      fallback={
        <p class="shop-status">
          Your session ended.{" "}
          <a href={loginHref(currentPublicUrl(), host())}>Sign in again</a>.
        </p>
      }
    >
      {(current) => (
        <>
          <Show when={props.verified === "1" && current().emailVerified}>
            <p class="account-alert" role="status">
              Email verified. Your account is ready.
            </p>
          </Show>
          <Show when={props.emailChanged === "1"}>
            <p class="account-alert" role="status">
              Email updated. Your new address is active.
            </p>
          </Show>
          <Show when={verificationError()}>
            {(message) => (
              <p class="account-alert account-alert-error" role="alert">
                {message()}
              </p>
            )}
          </Show>

          <Show when={show("shop")}>
          <section class="account-band" aria-labelledby="account-shop">
            <header class="account-band-head">
              <h2 id="account-shop">Shop</h2>
            </header>
            <div class="account-layout">
              <StoreCreditPanel />
              <OrdersPanel />
              <AddressesPanel />
              <PaymentMethodsPanel
                paymentSetupType={props.paymentSetupType}
                paymentSetupStatus={props.paymentSetupStatus}
              />
              <SubscriptionsPanel />
              <GiftCardsPanel />
            </div>
          </section>
          </Show>

          <Show when={show("security") || show("notifications") || show("developer")}>
          <section class="account-band" aria-labelledby="account-settings">
            <header class="account-band-head">
              <h2 id="account-settings">
                {section() === "notifications"
                  ? "Notifications"
                  : section() === "developer"
                    ? "Developer"
                    : "Security"}
              </h2>
            </header>
            <div class="account-layout">
          <Show when={show("security")}>
            <section class="account-panel" aria-labelledby="account-profile">
              <header class="account-panel-head">
                <h3 id="account-profile">Profile</h3>
                <span class="account-panel-badges">
                  <Show when={current().isAdmin}>
                    <span class="account-badge caps">Admin</span>
                  </Show>
                  <span
                    class={[
                      "account-badge",
                      "caps",
                      {
                        "is-verified": current().emailVerified,
                      },
                    ]}
                  >
                    {current().emailVerified ? "Verified" : "Unverified"}
                  </span>
                </span>
              </header>
              <p class="account-muted">
                Signed in as {current().email} · joined{" "}
                {current().createdAt
                  ? new Date(current().createdAt).toLocaleDateString()
                  : "—"}
              </p>

              <Show when={!current().emailVerified}>
                <VerificationBanner
                  email={current().email}
                  verified={current().emailVerified}
                />
              </Show>

              <form
                class="account-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  updateName.mutate(String(data.get("name") ?? "").trim());
                }}
              >
                <label class="account-field">
                  <span class="auth-label">Name</span>
                  <input
                    class="auth-input"
                    name="name"
                    type="text"
                    autocomplete="name"
                    value={current().name}
                    required
                    disabled={updateName.isPending}
                  />
                </label>
                <div class="account-form-foot">
                  <button
                    type="submit"
                    class="account-button account-button-primary"
                    disabled={updateName.isPending}
                  >
                    {updateName.isPending ? "Saving…" : "Save profile"}
                  </button>
                  <Show when={updateName.isSuccess}>
                    <span class="account-muted" role="status">
                      Saved.
                    </span>
                  </Show>
                  <Show when={nameError()}>
                    {(message) => (
                      <span class="shop-error" role="alert">
                        {message()}
                      </span>
                    )}
                  </Show>
                </div>
              </form>
            </section>
          </Show>

          <Show when={show("security")}>
            <section class="account-panel" aria-labelledby="account-email">
              <header class="account-panel-head">
                <h3 id="account-email">Email address</h3>
              </header>
              <p class="account-muted">
                Current address: <strong>{current().email}</strong>
              </p>
              <form
                class="account-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  setEmailChangeSent(null);
                  const data = new FormData(event.currentTarget);
                  changeEmail.mutate(
                    String(data.get("newEmail") ?? "").trim(),
                  );
                }}
              >
                <label class="account-field">
                  <span class="auth-label">New email</span>
                  <input
                    class="auth-input"
                    name="newEmail"
                    type="email"
                    autocomplete="email"
                    placeholder="new@example.com"
                    required
                    disabled={changeEmail.isPending}
                  />
                </label>
                <div class="account-form-foot">
                  <button
                    type="submit"
                    class="account-button"
                    disabled={changeEmail.isPending}
                  >
                    {changeEmail.isPending ? "Sending…" : "Change email"}
                  </button>
                  <Show when={emailChangeSent()}>
                    {(email) => (
                      <span class="account-muted" role="status">
                        Check {email()} for a verification link.
                      </span>
                    )}
                  </Show>
                  <Show when={emailError()}>
                    {(message) => (
                      <span class="shop-error" role="alert">
                        {message()}
                      </span>
                    )}
                  </Show>
                </div>
              </form>
            </section>
          </Show>

          <Show when={show("notifications")}>
            <section class="account-panel" aria-labelledby="account-notifications">
              <header class="account-panel-head">
                <h3 id="account-notifications">Notifications</h3>
              </header>
              <p class="account-muted">
                Order confirmations, shipping updates, and account/security
                emails — verification links and password resets — are
                transactional and always sent. These control optional emails.
              </p>
              <Show
                when={preferences.data}
                fallback={
                  <p class="account-muted">Loading notification settings…</p>
                }
              >
                {(currentPreferences) => (
                  <NotificationForm
                    preferences={
                      currentPreferences() ?? defaultNotificationPreferences
                    }
                  />
                )}
              </Show>
            </section>
          </Show>

          <Show when={show("security")}>
            <section class="account-panel" aria-labelledby="account-security">
              <header class="account-panel-head">
                <h3 id="account-security">Security</h3>
              </header>
              <p class="account-muted">
                New passwords are checked against Have I Been Pwned; breached
                passwords are rejected.
              </p>
              <form
                class="account-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const data = new FormData(event.currentTarget);
                  changePassword.mutate({
                    currentPassword: String(data.get("currentPassword") ?? ""),
                    newPassword: String(data.get("newPassword") ?? ""),
                  });
                }}
              >
                <label class="account-field">
                  <span class="auth-label">Current password</span>
                  <input
                    class="auth-input"
                    name="currentPassword"
                    type="password"
                    autocomplete="current-password"
                    required
                    disabled={changePassword.isPending}
                  />
                </label>
                <label class="account-field">
                  <span class="auth-label">New password</span>
                  <input
                    class="auth-input"
                    name="newPassword"
                    type="password"
                    autocomplete="new-password"
                    minlength={8}
                    placeholder="8 characters minimum"
                    required
                    disabled={changePassword.isPending}
                  />
                </label>
                <div class="account-form-foot">
                  <button
                    type="submit"
                    class="account-button"
                    disabled={changePassword.isPending}
                  >
                    {changePassword.isPending
                      ? "Updating…"
                      : "Change password"}
                  </button>
                  <Show when={changePassword.isSuccess}>
                    <span class="account-muted" role="status">
                      Password updated. Other sessions were signed out.
                    </span>
                  </Show>
                  <Show when={passwordError()}>
                    {(message) => (
                      <span class="shop-error" role="alert">
                        {message()}
                      </span>
                    )}
                  </Show>
                </div>
              </form>
            </section>
          </Show>

            <Show when={show("security")}><PasskeysPanel /></Show>

            <Show when={show("developer")}><DeveloperPanel /></Show>

            <Show when={show("developer")}><OneTimeTokenPanel /></Show>

          <Show when={show("security")}>
            <section class="account-panel" aria-labelledby="account-support">
              <header class="account-panel-head">
                <h3 id="account-support">Support</h3>
              </header>
              <p class="account-muted">
                Open a support ticket and follow replies from acw in one
                thread.
              </p>
              <a href={siteHref("/support", host())} class="account-button">
                Open support
              </a>
            </section>
          </Show>

          <Show when={show("security")}>
            <section class="account-panel" aria-labelledby="account-session">
              <header class="account-panel-head">
                <h3 id="account-session">Session</h3>
              </header>
              <p class="account-muted">
                Sign out of the account on this browser.
              </p>
              <button
                type="button"
                class="account-button"
                onClick={signOut}
                disabled={signOutPending()}
              >
                {signOutPending() ? "Signing out…" : "Sign out"}
              </button>
              <Show when={signOutError()}>
                <p class="shop-error" role="alert">
                  {signOutError()}
                </p>
              </Show>
            </section>
          </Show>

          <Show when={show("security")}>
            <section
              class="account-panel account-panel-danger"
              aria-labelledby="account-delete"
            >
              <header class="account-panel-head">
                <h3 id="account-delete">Delete account</h3>
              </header>
              <p class="account-muted">
                Permanently delete this account and its saved preferences and
                cart.
              </p>
              <form class="account-form" onSubmit={deleteAccount}>
                <label class="account-field">
                  <span class="auth-label">Password</span>
                  <input
                    class="auth-input"
                    name="password"
                    type="password"
                    autocomplete="current-password"
                    required
                    disabled={deletePending()}
                  />
                </label>
                <label class="account-toggle">
                  <input
                    type="checkbox"
                    name="confirmDelete"
                    disabled={deletePending()}
                  />
                  <span class="account-toggle-copy">
                    I understand this cannot be undone.
                  </span>
                </label>
                <div class="account-form-foot">
                  <button
                    type="submit"
                    class="account-button account-button-danger"
                    disabled={deletePending()}
                  >
                    {deletePending() ? "Deleting…" : "Delete account"}
                  </button>
                  <Show when={deleteError()}>
                    {(message) => (
                      <span class="shop-error" role="alert">
                        {message()}
                      </span>
                    )}
                  </Show>
                </div>
              </form>
            </section>
          </Show>
            </div>
          </section>
          </Show>

          <Show when={show("admin")}>
          <Show when={current().isAdmin} fallback={<p class="shop-status">Admins only.</p>}>
            <section class="account-band" aria-labelledby="account-admin-band">
              <header class="account-band-head">
                <h2 id="account-admin-band">Administration</h2>
              </header>
              <div class="account-layout">
                <AdminPanel currentUserId={current().id} />
              </div>
            </section>
          </Show>
          </Show>
        </>
      )}
    </Show>
  );
}

export default function AccountPage(props: {
  verified?: string;
  error?: string;
  emailChanged?: string;
  paymentSetupType?: string;
  paymentSetupStatus?: string;
  section?: AccountSection;
}) {
  const title = () =>
    props.section === "shop"
      ? "Shop"
      : props.section === "notifications"
        ? "Notifications"
        : props.section === "developer"
          ? "Developer"
          : props.section === "security"
            ? "Security"
            : props.section === "admin"
              ? "Administration"
              : "Your account";
  const lede = () =>
    props.section === "shop"
      ? "Store credit, orders, addresses, payment methods, subscriptions, and gift cards."
      : props.section === "notifications"
        ? "Optional email updates — transactional account and order mail is always sent."
        : props.section === "developer"
          ? "API keys, JWTs, and one-time sign-in links."
          : props.section === "security"
            ? "Profile, email, passkeys, password, sessions, and account deletion."
            : props.section === "admin"
              ? "User administration for account admins."
              : "Store credit, orders, addresses, payment methods, subscriptions, gift cards, and account settings.";
  return (
    <main class="account-page">
      <RouteStyles id="account" css={accountCss} />
      <header class="shop-header">
        <p class="shop-kicker caps">
          {props.section ? `Dashboard / ${props.section}` : "Account"}
        </p>
        <h1>{title()}</h1>
        <p class="shop-lede">{lede()}</p>
      </header>
      <Loading fallback={<p class="shop-status">Loading your account…</p>}>
        <AccountContent
          verified={props.verified}
          error={props.error}
          emailChanged={props.emailChanged}
          paymentSetupType={props.paymentSetupType}
          paymentSetupStatus={props.paymentSetupStatus}
          section={props.section}
        />
      </Loading>
    </main>
  );
}
