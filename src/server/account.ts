import "server-only";

import * as Sentry from "@sentry/solid/solid2";
import { getRequestEvent } from "@solidjs/web";

import { auth } from "../lib/auth";

export interface Account {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  createdAt: string;
}

/** The signed-in Better Auth account for this request, or null. */
export async function readAccount(): Promise<Account | null> {
  const event = getRequestEvent();
  if (!event) return null;

  try {
    const session = await auth.api.getSession({
      headers: event.request.headers,
    });
    const user = session?.user;
    if (!user) return null;
    Sentry.setUser({ id: user.id, email: user.email, username: user.name });
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: Boolean(user.emailVerified),
      createdAt:
        user.createdAt instanceof Date
          ? user.createdAt.toISOString()
          : String(user.createdAt ?? ""),
    };
  } catch (error) {
    Sentry.captureException(error, {
      tags: { area: "auth", operation: "readAccount" },
    });
    console.error("account: could not read Better Auth session", error);
    return null;
  }
}

/** Throws unless the request carries a valid Better Auth session. */
export async function requireAccount(): Promise<Account> {
  const account = await readAccount();
  if (!account) {
    throw new Error("You need to sign in to use your cart.");
  }
  return account;
}
