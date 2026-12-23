import { describe, expect, it } from "vitest";
import {
  betterStackOptions,
  describeInteraction,
  interactionLogAttributes,
  redactSensitive,
} from "../src/betterstack";

describe("describeInteraction", () => {
  it("extracts non-content identifiers from a command interaction", () => {
    const context = describeInteraction({
      id: "555",
      type: 2,
      guild_id: "100",
      channel_id: "200",
      data: { name: "ping", options: [{ value: "secret" }] },
      member: { user: { id: "42", username: "alice" } },
    });

    expect(context).toEqual({
      typeName: "application_command",
      command: "ping",
      userId: "42",
      username: "alice",
      guildId: "100",
      channelId: "200",
      interactionId: "555",
    });
    expect(JSON.stringify(interactionLogAttributes(context))).not.toContain(
      "secret",
    );
  });

  it("extracts modal custom IDs and direct user data", () => {
    const context = describeInteraction({
      type: 5,
      data: { custom_id: "manage_role_modal" },
      user: { id: 42, username: "owner" },
    });

    expect(context).toEqual({
      typeName: "modal_submit",
      command: "manage_role_modal",
      userId: "42",
      username: "owner",
    });
  });

  it("handles PING and invalid payloads without throwing", () => {
    expect(describeInteraction({ type: 1 })).toEqual({ typeName: "ping" });
    expect(describeInteraction("not a map")).toEqual({ typeName: "unknown" });
    expect(describeInteraction({ type: 99 })).toEqual({ typeName: "type_99" });
  });
});

describe("betterStackOptions", () => {
  it("configures Better Stack errors with privacy defaults", () => {
    const options = betterStackOptions({
      BETTERSTACK_DSN: " https://public@example.invalid/1 ",
      BETTERSTACK_ENVIRONMENT: "production",
      CF_VERSION_METADATA: { id: "version-123" },
    });

    expect(options.dsn).toBe("https://public@example.invalid/1");
    expect(options.enabled).toBe(true);
    expect(options.environment).toBe("production");
    expect(options.release).toBe("version-123");
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    });
  });

  it("disables when no DSN is configured", () => {
    const disabled = betterStackOptions({});
    expect(disabled.enabled).toBe(false);
    expect(disabled.dsn).toBeUndefined();
    expect(disabled.environment).toBe("production");
  });

  it("redacts sensitive keys in events and injects trace context when present", () => {
    const options = betterStackOptions({
      BETTERSTACK_DSN: "https://public@example.invalid/1",
    });
    const event = {
      message: "failed",
      extra: {
        token: "secret",
        nested: { cookie: "session", safe: "kept" },
        list: [{ password: "hunter2", role: "Knight" }],
      },
      contexts: {},
    };

    expect(redactSensitive(event)).toEqual({
      message: "failed",
      extra: {
        token: "[Filtered]",
        nested: { cookie: "[Filtered]", safe: "kept" },
        list: [{ password: "[Filtered]", role: "Knight" }],
      },
      contexts: {},
    });
    const filtered = options.beforeSend?.(event as never, {});
    expect(JSON.stringify(filtered)).not.toContain("hunter2");
    expect(JSON.stringify(filtered)).toContain("Knight");
  });
});
