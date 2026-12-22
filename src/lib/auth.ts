import "server-only";

import { dash } from "@better-auth/infra";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { captcha } from "better-auth/plugins";
import { env } from "virtual:solid-env/server";

import { authDb } from "./auth-db";
import * as authSchema from "./auth-schema";
import {
  sendExistingUserSignUpEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./email";

const turnstileHostnames = env.TURNSTILE_HOSTNAMES.split(",")
  .map((hostname) => hostname.trim())
  .filter(Boolean);

function verificationPurpose(token: string): "signup" | "email-change" {
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1]!.replaceAll("-", "+").replaceAll("_", "/")),
    ) as { updateTo?: string };
    return payload.updateTo ? "email-change" : "signup";
  } catch {
    return "signup";
  }
}

export const auth = betterAuth({
  appName: "acw",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: ["https://www.acw.rest"],
  database: drizzleAdapter(authDb, {
    provider: "pg",
    schema: authSchema,
  }),
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url, token }) => {
      await sendPasswordResetEmail({
        to: user.email,
        name: user.name,
        url,
        idempotencyKey: `reset-password/${user.id}/${token}`,
      });
    },
    onExistingUserSignUp: async ({ user }) => {
      await sendExistingUserSignUpEmail({
        to: user.email,
        name: user.name,
        idempotencyKey: `existing-user-sign-up/${user.id}/${Math.floor(Date.now() / 60_000)}`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url, token }) => {
      await sendVerificationEmail({
        to: user.email,
        name: user.name,
        url,
        idempotencyKey: `verify-email/${user.id}/${token}`,
        purpose: verificationPurpose(token),
      });
    },
  },
  user: {
    changeEmail: {
      enabled: true,
    },
    deleteUser: {
      enabled: true,
    },
  },
  advanced: {
    ipAddress: {
      // Cloudflare sets this on every request at the edge. Do not fall back
      // to client-supplied headers like x-forwarded-for.
      ipAddressHeaders: ["cf-connecting-ip"],
    },
  },
  plugins: [
    dash({
      apiKey: env.BETTER_AUTH_API_KEY,
    }),
    captcha({
      provider: "cloudflare-turnstile",
      secretKey: env.TURNSTILE_SECRET,
      expectedAction: "auth",
      allowedHostnames: turnstileHostnames,
      endpoints: [
        "/sign-up/email",
        "/sign-in/email",
        "/request-password-reset",
      ],
    }),
  ],
});
