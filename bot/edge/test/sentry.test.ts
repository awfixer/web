import { describe, expect, it } from "vitest";
import {
  describeInteraction,
  interactionLogAttributes,
  redactSensitive,
  sentryOptions,
} from "../src/sentry";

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

describe("sentryOptions", () => {
  it("configures production defaults, trace propagation, and privacy", () => {
    const options = sentryOptions({
      SENTRY_DSN: " https://public@example.invalid/1 ",
      SENTRY_ENVIRONMENT: "production",
      ORIGIN_URL: "https://kingdombot.fly.dev/",
      CF_VERSION_METADATA: { id: "version-123" },
    });

    expect(options.dsn).toBe("https://public@example.invalid/1");
    expect(options.enabled).toBe(true);
    expect(options.environment).toBe("production");
    expect(options.release).toBe("version-123");
    expect(options.tracesSampleRate).toBe(0.2);
    expect(options.tracePropagationTargets).toEqual([
      "https://kingdombot.fly.dev",
    ]);
    expect(options.dataCollection).toMatchObject({
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
    });
  });

  it("honors sample-rate overrides and disables when no DSN is configured", () => {
    const configured = sentryOptions({
      SENTRY_DSN: "https://public@example.invalid/1",
      SENTRY_ENVIRONMENT: "staging",
      SENTRY_TRACES_SAMPLE_RATE: "0.75",
    });
    expect(configured.enabled).toBe(true);
    expect(configured.tracesSampleRate).toBe(0.75);

    const disabled = sentryOptions({});
    expect(disabled.enabled).toBe(false);
    expect(disabled.dsn).toBeUndefined();
    expect(disabled.tracePropagationTargets).toEqual([]);
    expect(disabled.tracesSampleRate).toBe(0.2);
  });

  it("redacts sensitive keys in events, logs, and metrics", () => {
    const options = sentryOptions({ SENTRY_DSN: "https://public@example.invalid/1" });
    const event = {
      message: "failed",
      extra: {
        token: "secret",
        nested: { cookie: "session", safe: "kept" },
        list: [{ password: "hunter2", role: "Knight" }],
      },
    };

    expect(redactSensitive(event)).toEqual({
      message: "failed",
      extra: {
        token: "[Filtered]",
        nested: { cookie: "[Filtered]", safe: "kept" },
        list: [{ password: "[Filtered]", role: "Knight" }],
      },
    });

    const log = { body: "test", attributes: { authorization: "Bearer x", ok: true } };
    expect(options.beforeSendLog?.(log as never)).toEqual({
      body: "test",
      attributes: { authorization: "[Filtered]", ok: true },
    });

    const metric = { name: "discord.interactions", attributes: { secret: "x", ok: 1 } };
    expect(options.beforeSendMetric?.(metric as never)).toEqual({
      name: "discord.interactions",
      attributes: { secret: "[Filtered]", ok: 1 },
    });
  });
});
