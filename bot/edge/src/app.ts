import * as Sentry from "@sentry/cloudflare";
import { verifyDiscordSignature } from "./discord";
import {
  describeInteraction,
  interactionLogAttributes,
  interactionMetricAttributes,
  setInteractionScope,
  type DiscordInteractionContext,
  type SentryEnv,
} from "./sentry";

export interface Env extends SentryEnv {
  DISCORD_PUBLIC_KEY?: string;
  ORIGIN_URL?: string;
}

const INTERACTIONS_PATHS = new Set(["/interactions", "/api/discord/interactions"]);
const UPSTREAM_TIMEOUT_MS = 2500;
const PROXY_TIMEOUT_MS = 5000;
const DISCORD_PING = 1;

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: { ...JSON_HEADERS, ...(init.headers ?? {}) },
  });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizedConfig(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed : undefined;
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

function recordRejection(reason: string): void {
  Sentry.metrics.count("discord.interactions.rejected", 1, {
    attributes: { reason },
  });
}

function interactionTags(
  context: DiscordInteractionContext,
  extra: Record<string, string> = {},
): Record<string, string> {
  const tags: Record<string, string> = {
    "discord.source": "edge",
    "discord.interaction_type": context.typeName,
    ...extra,
  };

  if (context.command) tags["discord.command"] = context.command;
  if (context.guildId) tags["discord.guild_id"] = context.guildId;
  if (context.channelId) tags["discord.channel_id"] = context.channelId;
  if (context.userId) tags["discord.user_id"] = context.userId;
  return tags;
}

export async function handleRequest(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const publicKey = normalizedConfig(env.DISCORD_PUBLIC_KEY);
  const originUrl = normalizedConfig(env.ORIGIN_URL)?.replace(/\/+$/, "");

  if (request.method === "GET" && url.pathname === "/health") {
    return json({
      status: "ok",
      service: "kingdombot-edge",
      configured: {
        discord_public_key: Boolean(publicKey),
        origin_url: Boolean(originUrl),
      },
    });
  }

  if (request.method === "POST" && INTERACTIONS_PATHS.has(url.pathname)) {
    return handleInteraction(request, publicKey, originUrl);
  }

  // GET/HEAD requests proxy to the Fly origin: the gated status page, static
  // assets, and the bot-owned OAuth callbacks (/auth/:provider/callback).
  if (request.method === "GET" || request.method === "HEAD") {
    if (originUrl) {
      return proxyToOrigin(request, originUrl, url);
    }

    if (url.pathname === "/") {
      return json({
        service: "kingdombot-edge",
        endpoints: {
          health: "/health",
          interactions: "/interactions",
        },
        origin_configured: false,
      });
    }
  }

  return json({ error: "Not found." }, { status: 404 });
}

async function proxyToOrigin(
  request: Request,
  originUrl: string,
  url: URL,
): Promise<Response> {
  const startedAt = Date.now();

  try {
    const upstream = await fetch(`${originUrl}${url.pathname}${url.search}`, {
      method: request.method,
      headers: {
        accept: request.headers.get("accept") ?? "*/*",
        cookie: request.headers.get("cookie") ?? "",
        "x-kingdombot-edge": "1",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
    });

    const headers = new Headers(upstream.headers);
    headers.set("cache-control", "no-store");
    const durationMs = Date.now() - startedAt;

    Sentry.metrics.count("edge.origin_requests", 1, {
      attributes: { outcome: "success", status: upstream.status },
    });
    Sentry.metrics.distribution("edge.origin_request.duration", durationMs, {
      unit: "millisecond",
      attributes: { outcome: "success", status: upstream.status },
    });
    Sentry.logger.info("Proxied request to Fly origin", {
      method: request.method,
      path: url.pathname,
      status: upstream.status,
      duration_ms: durationMs,
    });

    return new Response(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    const timedOut = isTimeoutError(error);
    const durationMs = Date.now() - startedAt;
    const outcome = timedOut ? "timeout" : "failure";

    Sentry.captureException(error, {
      tags: {
        "kingdombot.surface": "proxy",
        "http.outcome": outcome,
      },
    });
    Sentry.metrics.count("edge.origin_requests", 1, {
      attributes: { outcome },
    });
    Sentry.metrics.distribution("edge.origin_request.duration", durationMs, {
      unit: "millisecond",
      attributes: { outcome },
    });
    Sentry.logger.error("Fly origin request failed", {
      method: request.method,
      path: url.pathname,
      outcome,
      duration_ms: durationMs,
    });

    return json(
      { error: timedOut ? "Origin timed out." : "Origin request failed." },
      { status: timedOut ? 504 : 502 },
    );
  }
}

async function handleInteraction(
  request: Request,
  publicKey: string | undefined,
  originUrl: string | undefined,
): Promise<Response> {
  const startedAt = Date.now();

  if (!publicKey) {
    recordRejection("not_configured");
    return json(
      { error: "Discord interactions are not configured." },
      { status: 503 },
    );
  }

  const signature = request.headers.get("x-signature-ed25519");
  const timestamp = request.headers.get("x-signature-timestamp");
  const rawBody = await request.arrayBuffer();
  const body = new Uint8Array(rawBody);

  const verified = await Sentry.startSpan(
    { name: "discord.verify_signature", op: "discord.verify" },
    async (span) => {
      if (!signature || !timestamp) {
        span.setAttribute("discord.signature_present", false);
        return false;
      }

      const valid = await verifyDiscordSignature({
        publicKeyHex: publicKey,
        timestamp,
        body,
        signatureHex: signature,
      });
      span.setAttribute("discord.signature_present", true);
      span.setAttribute("discord.signature_valid", valid);
      return valid;
    },
  );

  if (!verified || !signature || !timestamp) {
    recordRejection("invalid_signature");
    Sentry.logger.warn("Rejected Discord interaction", {
      reason: "invalid_signature",
      source: "edge",
    });
    return json({ error: "Invalid request signature." }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = Sentry.startSpan(
      { name: "discord.parse_payload", op: "discord.parse" },
      () => JSON.parse(new TextDecoder().decode(body)) as unknown,
    );
  } catch (error) {
    recordRejection("invalid_json");
    Sentry.logger.warn("Rejected Discord interaction", {
      reason: "invalid_json",
      source: "edge",
      error: error instanceof Error ? error.name : "unknown",
    });
    return json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const context = describeInteraction(payload);
  setInteractionScope(context);
  const logAttributes = interactionLogAttributes(context);

  // Answer Discord's endpoint validation PING at the edge.
  if (isRecord(payload) && payload.type === DISCORD_PING) {
    const metricAttributes = {
      ...interactionMetricAttributes(context),
      outcome: "pong",
    };

    Sentry.metrics.count("discord.interactions", 1, {
      attributes: metricAttributes,
    });
    Sentry.metrics.distribution(
      "discord.interaction.duration",
      Date.now() - startedAt,
      { unit: "millisecond", attributes: metricAttributes },
    );
    Sentry.logger.debug("Answered Discord PING at the edge", logAttributes);

    return json({ type: 1 });
  }

  if (!originUrl) {
    recordRejection("origin_not_configured");
    Sentry.logger.warn("Discord interaction origin is not configured", logAttributes);
    return json({ error: "Fly origin is not configured." }, { status: 503 });
  }

  const forwardAttributes: Record<string, string> = {
    "discord.source": "edge",
    "discord.interaction_type": context.typeName,
  };
  if (context.command) forwardAttributes["discord.command"] = context.command;
  if (context.guildId) forwardAttributes["discord.guild_id"] = context.guildId;

  try {
    const upstream = await Sentry.startSpan(
      {
        name: "discord.forward_interaction",
        op: "discord.forward",
        attributes: forwardAttributes,
      },
      () =>
        fetch(`${originUrl}/api/discord/interactions`, {
          method: "POST",
          headers: {
            "content-type": request.headers.get("content-type") ?? "application/json",
            "x-signature-ed25519": signature,
            "x-signature-timestamp": timestamp,
            "x-kingdombot-edge": "1",
          },
          body: rawBody,
          signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
        }),
    );

    // Buffer interaction responses so the body is fully decoded and flushed
    // before returning it to Discord (interaction callbacks are small).
    const upstreamBody = await upstream.text();
    const headers = new Headers();
    const contentType = upstream.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
    headers.set("cache-control", "no-store");

    const durationMs = Date.now() - startedAt;
    const outcome = upstream.status >= 500 ? "origin_error" : "forwarded";
    const metricAttributes = {
      ...interactionMetricAttributes(context),
      outcome,
    };

    Sentry.metrics.count("discord.interactions", 1, {
      attributes: metricAttributes,
    });
    Sentry.metrics.distribution("discord.interaction.duration", durationMs, {
      unit: "millisecond",
      attributes: metricAttributes,
    });
    Sentry.logger.info("Forwarded Discord interaction to origin", {
      ...logAttributes,
      status: upstream.status,
      duration_ms: durationMs,
    });
    Sentry.getActiveSpan()?.setAttribute("discord.origin_status", upstream.status);

    return new Response(upstreamBody, {
      status: upstream.status,
      headers,
    });
  } catch (error) {
    const timedOut = isTimeoutError(error);
    const durationMs = Date.now() - startedAt;
    const outcome = timedOut ? "timeout" : "failure";
    const metricAttributes = {
      ...interactionMetricAttributes(context),
      outcome,
    };

    Sentry.captureException(error, {
      tags: interactionTags(context, { "discord.outcome": outcome }),
    });
    Sentry.metrics.count("discord.interactions", 1, {
      attributes: metricAttributes,
    });
    Sentry.metrics.distribution("discord.interaction.duration", durationMs, {
      unit: "millisecond",
      attributes: metricAttributes,
    });
    Sentry.logger.error(
      timedOut
        ? "Origin timed out for Discord interaction"
        : "Origin request failed for Discord interaction",
      {
        ...logAttributes,
        outcome,
        duration_ms: durationMs,
        error: error instanceof Error ? error.name : "unknown",
      },
    );

    return json(
      { error: timedOut ? "Origin timed out." : "Origin request failed." },
      { status: timedOut ? 504 : 502 },
    );
  }
}
