import { describe, expect, test } from "vitest";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils } from "better-auth/plugins";

// account.ts's import graph builds a (lazy) Neon client, so it is imported
// dynamically after a syntactically valid DATABASE_URL exists — CI has no
// real one, and no query runs.
process.env.DATABASE_URL ??= "postgres://test:test@localhost:5432/test";

const { readSessionForRequest, sessionCookieCandidates } = await import(
  "./account"
);

// Test-only auth instance: testUtils exposes privileged helpers on ctx.test,
// so it must never be part of the production auth config.
function createTestAuth() {
  const db = {
    user: [] as Record<string, unknown>[],
    session: [] as Record<string, unknown>[],
    account: [] as Record<string, unknown>[],
    verification: [] as Record<string, unknown>[],
  };
  return betterAuth({
    baseURL: "http://localhost:3000",
    secret: "test-secret-test-secret-test-secret-32",
    database: memoryAdapter(db),
    emailAndPassword: { enabled: true },
    plugins: [testUtils()],
  });
}

describe("Better Auth test utils (test-only instance)", () => {
  test("creates users, logs them in, and exposes auth headers/cookies", async () => {
    const auth = createTestAuth();
    const ctx = await auth.$context;
    const test = ctx.test;

    const user = test.createUser({
      email: "ada@example.com",
      name: "Ada Lovelace",
    });
    const saved = await test.saveUser(user);
    expect(saved.email).toBe("ada@example.com");

    const login = await test.login({ userId: saved.id });
    const session = await auth.api.getSession({ headers: login.headers });
    expect(session?.user.id).toBe(saved.id);
    expect(session?.user.email).toBe("ada@example.com");

    const headers = await test.getAuthHeaders({ userId: saved.id });
    const fromHeaders = await auth.api.getSession({ headers });
    expect(fromHeaders?.user.id).toBe(saved.id);

    const cookies = await test.getCookies({
      userId: saved.id,
      domain: "localhost",
    });
    expect(cookies.length).toBeGreaterThan(0);
    expect(cookies[0]?.name).toContain("session_token");
    expect(cookies[0]?.httpOnly).toBe(true);

    await test.deleteUser(saved.id);
    const gone = await auth.api.getSession({ headers: login.headers });
    expect(gone).toBeNull();
  });

  test("readSessionForRequest retries past a stale same-name cookie", async () => {
    // The pre-accounts-split shape: auth used to live on acw.rest, so the
    // browser holds a HOST-ONLY session cookie there whose token is long
    // dead, while the live session rides the Domain=.acw.rest cookie.
    // Better Auth reads the first same-name cookie, so the plain read
    // returns null; readSessionForRequest must retry the other cookies.
    const auth = createTestAuth();
    const ctx = await auth.$context;
    const test = ctx.test;

    const user = test.createUser({ email: "grace@example.com", name: "Grace" });
    const saved = await test.saveUser(user);
    const login = await test.login({ userId: saved.id });
    const liveCookie = login.headers.get("cookie") ?? "";

    const stale = "better-auth.session_token=dead-token.sig";
    const both = `${stale}; ${liveCookie}`;

    const plain = await auth.api.getSession({
      headers: new Headers({ cookie: both }),
    });
    // The bug this guards against: first-wins reads the dead token.
    expect(plain?.user).toBeUndefined();

    const request = new Request("https://acw.rest/", {
      headers: { cookie: both },
    });
    const recovered = await readSessionForRequest(request, auth);
    expect(recovered?.user.id).toBe(saved.id);

    // A request whose only session cookie is the live one still works.
    const clean = await readSessionForRequest(
      new Request("https://acw.rest/", { headers: { cookie: liveCookie } }),
      auth,
    );
    expect(clean?.user.id).toBe(saved.id);

    // And the pure extraction collects same-name cookies in jar order.
    expect(sessionCookieCandidates(request)).toEqual([stale, liveCookie]);
  });
});
