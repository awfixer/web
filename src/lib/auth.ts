import "server-only";

import { apiKey } from "@better-auth/api-key";
import { passkey } from "@better-auth/passkey";
import { dash } from "@better-auth/infra";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import {
  APIError,
  createAuthMiddleware,
  getSessionFromCtx,
} from "better-auth/api";
import {
  admin,
  bearer,
  captcha,
  deviceAuthorization,
  haveIBeenPwned,
  jwt,
  lastLoginMethod,
  oneTimeToken,
} from "better-auth/plugins";
import { emailHarmony } from "better-auth-harmony";
import { env } from "virtual:solid-env/server";

import { parseList } from "./admin";
import { authDb } from "./auth-db";
import * as authSchema from "./auth-schema";
import {
  sendExistingUserSignUpEmail,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from "./email";
import {
  canRegisterPasskey,
  isMfaVerifiedSessionPath,
  isPasskeySessionVerificationPath,
  isPendingMfaAllowedPath,
} from "./mfa";

const turnstileHostnames = env.TURNSTILE_HOSTNAMES.split(",")
  .map((hostname) => hostname.trim())
  .filter(Boolean);
const adminUserIds = parseList(env.BETTER_AUTH_ADMIN_USER_IDS);
const deviceClientIds = parseList(env.DEVICE_AUTH_CLIENT_IDS);

// Production hosts share one Better Auth instance across acw.rest,
// accounts.acw.rest, and dash.acw.rest (cross-subdomain session cookie on
// .acw.rest, passkeys relying on the acw.rest RP ID). Local development keeps
// one origin on localhost.
function authHostname(): string {
  try {
    return new URL(env.BETTER_AUTH_URL).hostname.toLowerCase();
  } catch {
    return "acw.rest";
  }
}
const authHost = authHostname();
const sharedAcwHosts =
  authHost === "acw.rest" || authHost.endsWith(".acw.rest");
const trustedOrigins = sharedAcwHosts
  ? [
      "https://acw.rest",
      "https://www.acw.rest",
      "https://accounts.acw.rest",
      "https://dash.acw.rest",
      "https://discordbot.acw.rest",
    ]
  : [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://accounts.localhost:3000",
      "http://dash.localhost:3000",
    ];
const passkeyOrigins = sharedAcwHosts
  ? ["https://acw.rest", "https://accounts.acw.rest", "https://dash.acw.rest"]
  : [
      "http://localhost:3000",
      "http://127.0.0.1:3000",
      "http://accounts.localhost:3000",
      "http://dash.localhost:3000",
    ];
const discordProvider =
  env.DISCORD_CLIENT_ID && env.DISCORD_CLIENT_SECRET
    ? {
        discord: {
          clientId: env.DISCORD_CLIENT_ID,
          clientSecret: env.DISCORD_CLIENT_SECRET,
        },
      }
    : undefined;

function verificationPurpose(token: string): "signup" | "email-change" {
  try {
    const encoded = token
      .split(".")[1]!
      .replaceAll("-", "+")
      .replaceAll("_", "/");
    const padded = encoded + "=".repeat((4 - (encoded.length % 4)) % 4);
    const payload = JSON.parse(atob(padded)) as { updateTo?: string };
    return payload.updateTo ? "email-change" : "signup";
  } catch {
    return "signup";
  }
}

export const auth = betterAuth({
  appName: "acw",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins,
  socialProviders: discordProvider,
  account: {
    // Discord can omit email for phone-only accounts; linking is explicit from
    // a signed-in, MFA-verified session so a different email is fine.
    accountLinking: {
      allowDifferentEmails: true,
    },
  },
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
  session: {
    additionalFields: {
      mfaVerified: {
        type: "boolean",
        required: true,
        defaultValue: false,
        input: false,
      },
      stepUpAt: {
        type: "date",
        required: false,
        input: false,
      },
    },
  },
  databaseHooks: {
    session: {
      create: {
        before: async (session, context) => {
          const path = context?.path;
          return {
            data: {
              ...session,
              mfaVerified: isMfaVerifiedSessionPath(path),
              // Only a fresh passkey assertion unlocks the step-up surfaces
              // (accounts.acw.rest and dash.acw.rest).
              stepUpAt: isPasskeySessionVerificationPath(path)
                ? new Date()
                : null,
            },
          };
        },
      },
    },
  },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      const path = ctx.path;
      if (!path || path === "/get-session" || path === "/ok") return;
      const session = await getSessionFromCtx(ctx);
      if (!session) return;
      const mfaVerified = Boolean(
        (session.session as { mfaVerified?: boolean }).mfaVerified,
      );
      const passkeyCount = async () =>
        (
          await ctx.context.adapter.findMany({
            model: "passkey",
            where: [{ field: "userId", value: session.user.id }],
          })
        ).length;

      if (!mfaVerified) {
        if (
          path === "/passkey/generate-register-options" ||
          path === "/passkey/verify-registration"
        ) {
          if (!canRegisterPasskey(await passkeyCount(), mfaVerified)) {
            throw APIError.from("FORBIDDEN", {
              message: "Verify with your existing passkey before adding another.",
              code: "MFA_REQUIRED",
            });
          }
          return;
        }
        if (!isPendingMfaAllowedPath(path)) {
          throw APIError.from("FORBIDDEN", {
            message: "Set up and verify a passkey to continue.",
            code: "MFA_REQUIRED",
          });
        }
        return;
      }

      if (
        path === "/passkey/delete-passkey" &&
        (await passkeyCount()) <= 1
      ) {
        throw APIError.from("BAD_REQUEST", {
          message: "Add another passkey before removing your last one.",
          code: "LAST_PASSKEY",
        });
      }
    }),
  },
  advanced: {
    ipAddress: {
      // Cloudflare sets this on every request at the edge. Do not fall back
      // to client-supplied headers like x-forwarded-for.
      ipAddressHeaders: ["cf-connecting-ip"],
    },
    crossSubDomainCookies: sharedAcwHosts
      ? { enabled: true, domain: ".acw.rest" }
      : { enabled: false },
  },
  plugins: [
    dash({
      apiKey: env.BETTER_AUTH_API_KEY,
    }),
    passkey({
      rpID: sharedAcwHosts ? "acw.rest" : "localhost",
      origin: passkeyOrigins,
      rpName: "acw",
      authenticatorSelection: {
        userVerification: "required",
        residentKey: "preferred",
      },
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
    haveIBeenPwned(),
    emailHarmony(),
    admin(adminUserIds.length > 0 ? { adminUserIds } : undefined),
    apiKey({
      defaultPrefix: "acw_",
      requireName: true,
      rateLimit: {
        enabled: true,
        timeWindow: 60_000,
        maxRequests: 60,
      },
      enableSessionForAPIKeys: false,
    }),
    lastLoginMethod({
      customResolveMethod: (ctx) =>
        ctx.path === "/passkey/verify-registration" ? "passkey" : null,
    }),
    oneTimeToken({
      storeToken: "hashed",
      expiresIn: 5,
    }),
    jwt({
      // Issue JWTs on demand via GET /api/auth/token; avoid signing one on
      // every /get-session read.
      disableSettingJwtHeader: true,
    }),
    deviceAuthorization({
      verificationUri: "/device",
      validateClient: (clientId) => deviceClientIds.includes(clientId),
    }),
    bearer(),
  ],
});
