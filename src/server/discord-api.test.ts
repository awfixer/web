import { afterEach, describe, expect, it, vi } from "vitest";

import {
  buildDiscordAuthorizeUrl,
  DiscordApiError,
  exchangeDiscordCode,
  getDiscordUser,
  refreshDiscordAccessToken,
  updateDiscordRoleConnection,
} from "./discord-api";

const CLIENT_ID = "123456789012345678";
const CLIENT_SECRET = "discord-client-secret";
const REDIRECT_URI = "https://verify.acw.rest/callback";

afterEach(() => {
  vi.unstubAllGlobals();
});

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("Discord OAuth API", () => {
  it("builds the linked-role authorize URL with both scopes", () => {
    const url = new URL(
      buildDiscordAuthorizeUrl({
        clientId: CLIENT_ID,
        redirectUri: REDIRECT_URI,
        state: "state123",
      }),
    );
    expect(url.origin + url.pathname).toBe(
      "https://discord.com/oauth2/authorize",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(url.searchParams.get("scope")).toBe(
      "identify role_connections.write",
    );
    expect(url.searchParams.get("state")).toBe("state123");
    expect(url.searchParams.get("redirect_uri")).toBe(REDIRECT_URI);
    expect(url.searchParams.get("prompt")).toBe("consent");
  });

  it("exchanges the authorization code and parses the token response", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        access_token: "access_1",
        refresh_token: "refresh_1",
        expires_in: 604800,
        scope: "identify role_connections.write",
        token_type: "Bearer",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const tokens = await exchangeDiscordCode({
      code: "code_1",
      redirectUri: REDIRECT_URI,
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });

    expect(tokens).toEqual({
      accessToken: "access_1",
      refreshToken: "refresh_1",
      expiresInSeconds: 604800,
      scope: "identify role_connections.write",
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://discord.com/api/v10/oauth2/token");
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(headers.authorization).toBe(
      `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString("base64")}`,
    );
    const form = new URLSearchParams(init.body as string);
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("code_1");
    expect(form.get("redirect_uri")).toBe(REDIRECT_URI);
  });

  it("refreshes with a refresh_token grant", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({
        access_token: "access_2",
        refresh_token: "refresh_2",
        expires_in: 604800,
        scope: "identify role_connections.write",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const tokens = await refreshDiscordAccessToken({
      refreshToken: "refresh_1",
      clientId: CLIENT_ID,
      clientSecret: CLIENT_SECRET,
    });
    expect(tokens.accessToken).toBe("access_2");
    expect(tokens.refreshToken).toBe("refresh_2");
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const form = new URLSearchParams(init.body as string);
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(form.get("refresh_token")).toBe("refresh_1");
  });

  it("fetches the current Discord user with the access token", async () => {
    const fetchMock = vi.fn(async () =>
      jsonResponse({ id: "999", username: "ada", global_name: "Ada" }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const user = await getDiscordUser("access_1");
    expect(user).toEqual({ id: "999", username: "ada", globalName: "Ada" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("https://discord.com/api/v10/users/@me");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer access_1",
    );
  });

  it("PUTs the role connection payload to the application endpoint", async () => {
    const fetchMock = vi.fn(async () => jsonResponse({ metadata: {} }));
    vi.stubGlobal("fetch", fetchMock);
    const payload = {
      platform_name: "acw.rest",
      platform_username: "Ada",
      metadata: { tier: "2", verified: "1" },
    };

    await updateDiscordRoleConnection({
      accessToken: "access_1",
      applicationId: CLIENT_ID,
      payload,
    });

    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(
      `https://discord.com/api/v10/users/@me/applications/${CLIENT_ID}/role-connection`,
    );
    expect(init.method).toBe("PUT");
    expect((init.headers as Record<string, string>).authorization).toBe(
      "Bearer access_1",
    );
    expect(init.body).toBe(JSON.stringify(payload));
  });

  it("surfaces Discord error codes and status", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse(
          { error: "invalid_grant", error_description: "Invalid OAuth2 access token" },
          401,
        ),
      ),
    );
    await expect(getDiscordUser("bad")).rejects.toMatchObject({
      name: "DiscordApiError",
      status: 401,
      code: "invalid_grant",
      message: "Invalid OAuth2 access token",
    } satisfies Partial<DiscordApiError>);
  });
});
