import { describe, expect, test } from "vitest";
import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { testUtils } from "better-auth/plugins";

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
});
