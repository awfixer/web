import * as Sentry from "@sentry/cloudflare";
import type { CloudflareOptions } from "@sentry/cloudflare";

import { currentTraceContext } from "./tracing";

export interface BetterStackEnv {
  LOGS_DATABASE_URL?: string;
  BETTERSTACK_DSN?: string;
  BETTERSTACK_ENVIRONMENT?: string;
  CF_VERSION_METADATA?: {
    id?: string;
    tag?: string;
    timestamp?: string;
  };
}

export interface DiscordInteractionContext {
  typeName: string;
  command?: string;
  userId?: string;
  username?: string;
  guildId?: string;
  channelId?: string;
  interactionId?: string;
}

const SENSITIVE_KEY_PATTERN =
  /(token|secret|password|passwd|pwd|auth|signature|cookie|credential|api[_-]?key|private[_-]?key)/i;

function trimmed(value: string | undefined): string | undefined {
  const result = value?.trim();
  return result ? result : undefined;
}

function idString(value: unknown): string | undefined {
  if (typeof value === "string" && value !== "") return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function interactionTypeName(type: unknown): string {
  switch (type) {
    case 1:
      return "ping";
    case 2:
      return "application_command";
    case 3:
      return "message_component";
    case 4:
      return "autocomplete";
    case 5:
      return "modal_submit";
    default:
      return typeof type === "number" ? `type_${type}` : "unknown";
  }
}

/**
 * Extracts only small, non-content Discord identifiers for error scope and
 * structured logs. Never copies message content or interaction tokens.
 */
export function describeInteraction(payload: unknown): DiscordInteractionContext {
  if (!isRecord(payload)) {
    return { typeName: "unknown" };
  }

  const typeName = interactionTypeName(payload.type);
  const data = isRecord(payload.data) ? payload.data : undefined;
  const command =
    typeof data?.name === "string"
      ? data.name
      : typeof data?.custom_id === "string"
        ? data.custom_id
        : undefined;

  const member = isRecord(payload.member) ? payload.member : undefined;
  const memberUser = isRecord(member?.user) ? member.user : undefined;
  const directUser = isRecord(payload.user) ? payload.user : undefined;
  const user = memberUser ?? directUser;

  const context: DiscordInteractionContext = { typeName };
  if (command) context.command = command;

  const userId = idString(user?.id);
  if (userId) context.userId = userId;
  if (typeof user?.username === "string" && user.username) {
    context.username = user.username;
  }

  const guildId = idString(payload.guild_id);
  if (guildId) context.guildId = guildId;

  const channelId = idString(payload.channel_id);
  if (channelId) context.channelId = channelId;

  const interactionId = idString(payload.id);
  if (interactionId) context.interactionId = interactionId;

  return context;
}

export function interactionLogAttributes(
  context: DiscordInteractionContext,
): Record<string, string> {
  const attributes: Record<string, string> = {
    interaction_type: context.typeName,
    source: "edge",
  };

  if (context.command) attributes.command = context.command;
  if (context.userId) attributes.user_id = context.userId;
  if (context.username) attributes.username = context.username;
  if (context.guildId) attributes.guild_id = context.guildId;
  if (context.channelId) attributes.channel_id = context.channelId;
  if (context.interactionId) attributes.interaction_id = context.interactionId;

  return attributes;
}

export function interactionMetricAttributes(
  context: DiscordInteractionContext,
): Record<string, string> {
  const attributes: Record<string, string> = {
    interaction_type: context.typeName,
    source: "edge",
  };

  if (context.command) attributes.command = context.command;
  return attributes;
}

/**
 * Enriches the current request's Sentry-compatible error scope with Discord
 * user, tags, and identifiers.
 */
export function setInteractionScope(context: DiscordInteractionContext): void {
  const tags: Record<string, string> = {
    "discord.source": "edge",
    "discord.interaction_type": context.typeName,
  };

  if (context.command) tags["discord.command"] = context.command;
  if (context.guildId) tags["discord.guild_id"] = context.guildId;
  if (context.channelId) tags["discord.channel_id"] = context.channelId;
  Sentry.setTags(tags);

  if (context.userId) {
    const user: { id: string; username?: string } = { id: context.userId };
    if (context.username) user.username = context.username;
    Sentry.setUser(user);
  }

  const attributes: Record<string, string> = {
    "discord.interaction_type": context.typeName,
    "discord.source": "edge",
  };

  if (context.command) attributes["discord.command"] = context.command;
  if (context.userId) attributes["discord.user_id"] = context.userId;
  if (context.guildId) attributes["discord.guild_id"] = context.guildId;
  if (context.channelId) attributes["discord.channel_id"] = context.channelId;
  Sentry.setAttributes(attributes);

  Sentry.setContext("discord", {
    interaction_id: context.interactionId,
    interaction_type: context.typeName,
    command: context.command,
    guild_id: context.guildId,
    channel_id: context.channelId,
  });
}

/**
 * Recursively replaces values under credential-like keys before an error event
 * leaves the Worker.
 */
export function redactSensitive<T>(value: T, seen = new WeakSet<object>()): T {
  if (Array.isArray(value)) {
    return value.map((entry) => redactSensitive(entry, seen)) as T;
  }

  if (value !== null && typeof value === "object") {
    if (seen.has(value)) return "[Circular]" as T;
    seen.add(value);

    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      result[key] = SENSITIVE_KEY_PATTERN.test(key)
        ? "[Filtered]"
        : redactSensitive(entry, seen);
    }

    seen.delete(value);
    return result as T;
  }

  return value;
}

/**
 * Sentry-compatible error reporting pointed at Better Stack. Logs, traces,
 * and custom metrics go to the Better Stack OpenTelemetry source through
 * Cloudflare Workers Observability and src/telemetry.ts.
 */
export function betterStackOptions(env: BetterStackEnv): CloudflareOptions {
  const dsn = trimmed(env.BETTERSTACK_DSN);
  const environment = trimmed(env.BETTERSTACK_ENVIRONMENT) ?? "production";

  return {
    dsn,
    enabled: Boolean(dsn),
    environment,
    release: trimmed(env.CF_VERSION_METADATA?.id),
    dataCollection: {
      // Discord interaction payloads contain user content; only send explicit
      // identifiers and metadata we set ourselves.
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      stackFrameVariables: false,
      databaseQueryData: false,
      queues: false,
      graphQL: { document: false, variables: false },
      genAI: { inputs: false, outputs: false },
      mcp: { inputs: false, outputs: false },
    },
    beforeSend(event) {
      const scrubbed = redactSensitive(event);
      const trace = currentTraceContext();
      if (trace) {
        scrubbed.contexts = {
          ...scrubbed.contexts,
          trace: {
            trace_id: trace.traceId,
            span_id: trace.spanId,
          },
        };
      }
      return scrubbed;
    },
  };
}
