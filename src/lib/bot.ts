import { GET } from "@solidjs/web/server-functions";

import { requireStepUpAccount } from "../server/account";
import { botApi, linkedDiscordId } from "../server/bot";
import { getDiscordRoleStatus } from "../server/discord-role";
import type { DiscordRoleStatus } from "./discord-role";

export interface BotStatus {
  gateway: string;
  username: string | null;
  guilds: number | null;
  uptimeSeconds: number;
  version: string;
  guildConfigured: boolean;
  interactionsConfigured: boolean;
}

export interface BotProviderLink {
  id: string;
  label: string;
  description: string;
  configured: boolean;
  connected: boolean;
  displayName: string | null;
}

export interface BotNowPlaying {
  name: string;
  type: string;
  url: string | null;
  imageUrl: string | null;
  album: string | null;
  artists: string[];
  isPlaying: boolean;
}

export type BotMemberState =
  | "member"
  | "not_member"
  | "not_configured"
  | "failed"
  | "unchecked";

export interface BotDashboard {
  configured: boolean;
  status: BotStatus | null;
  discordLinked: boolean;
  discordId: string | null;
  memberState: BotMemberState;
  profile: { username: string | null; displayName: string | null } | null;
  providers: BotProviderLink[];
  nowPlaying: BotNowPlaying | null;
  playbackState: string;
  error: string | null;
  discordAccess: DiscordRoleStatus;
}

const DEFAULT_PROVIDERS: BotProviderLink[] = [
  {
    id: "spotify",
    label: "Spotify",
    description:
      "Powers /track, /album, and /artist in Discord. Personal-tier apps allow the owner plus up to 5 allowlisted users.",
    configured: false,
    connected: false,
    displayName: null,
  },
  {
    id: "github",
    label: "GitHub",
    description: "Links your GitHub profile to the bot.",
    configured: false,
    connected: false,
    displayName: null,
  },
];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function mapStatus(data: unknown): BotStatus | null {
  const root = asRecord(data);
  if (!root) return null;
  const discord = asRecord(root.discord) ?? {};
  return {
    gateway: asString(discord.state) ?? "unknown",
    username: asString(discord.username),
    guilds: typeof discord.guilds === "number" ? discord.guilds : null,
    uptimeSeconds:
      typeof root.uptime_seconds === "number" ? root.uptime_seconds : 0,
    version: asString(root.version) ?? "unknown",
    guildConfigured: root.guild_configured === true,
    interactionsConfigured: root.interactions_configured === true,
  };
}

function mapProviders(data: unknown): BotProviderLink[] {
  const root = asRecord(data);
  const raw = Array.isArray(root?.providers) ? root.providers : [];
  const mapped = raw
    .map((entry) => {
      const item = asRecord(entry);
      if (!item) return null;
      const id = asString(item.id);
      if (!id) return null;
      return {
        id,
        label: asString(item.label) ?? id,
        description: asString(item.description) ?? "",
        configured: item.configured === true,
        connected: item.connected === true,
        displayName: asString(item.display_name),
      } satisfies BotProviderLink;
    })
    .filter((item): item is BotProviderLink => item !== null);
  if (mapped.length > 0) return mapped;
  return DEFAULT_PROVIDERS.map((provider) => ({ ...provider }));
}

function mapNowPlaying(data: unknown): BotNowPlaying | null {
  const root = asRecord(data);
  const raw = asRecord(root?.now_playing);
  if (!raw) return null;
  const name = asString(raw.name);
  if (!name) return null;
  const artists = Array.isArray(raw.artists)
    ? raw.artists
        .map((artist) => asString(asRecord(artist)?.name))
        .filter((name): name is string => name !== null)
    : [];
  return {
    name,
    type: asString(raw.type) ?? "track",
    url: asString(raw.url),
    imageUrl: asString(raw.image_url),
    album: asString(asRecord(raw.album)?.name),
    artists,
    isPlaying: raw.is_playing === true,
  };
}

function mapMemberState(value: unknown): BotMemberState {
  switch (value) {
    case "member":
    case "not_member":
    case "not_configured":
    case "failed":
      return value;
    default:
      return "failed";
  }
}

/**
 * Dashboard bot snapshot: bot status, the linked Discord identity's guild
 * membership and provider links, and the current Spotify playback summary.
 * Requires an MFA-verified session with a fresh passkey step-up.
 */
export const getBotDashboard = GET(async (): Promise<BotDashboard> => {
  "use server";
  const account = await requireStepUpAccount();
  const discordId = await linkedDiscordId(account.id);

  // The status call and (when linked) the user call are independent — start
  // both now so the snapshot waits on one bot round-trip, not two.
  const userResultPromise = discordId
    ? botApi(`/api/bot/users/${encodeURIComponent(discordId)}`, { discordId })
    : null;
  const statusResultPromise = botApi("/api/bot/status");
  // Discord role status only touches Neon (not the bot API), so it overlaps
  // the bot round-trips.
  const discordAccessPromise = getDiscordRoleStatus(discordId, account.id);
  const statusResult = await statusResultPromise;
  const status = statusResult.ok ? mapStatus(statusResult.data) : null;

  if (!discordId || !userResultPromise) {
    return {
      configured: statusResult.ok,
      status,
      discordLinked: false,
      discordId: null,
      memberState: "unchecked",
      profile: null,
      providers: DEFAULT_PROVIDERS.map((provider) => ({ ...provider })),
      nowPlaying: null,
      playbackState: "not_linked",
      error: statusResult.ok
        ? null
        : (statusResult.error ?? "The bot API is not configured yet."),
      discordAccess: await discordAccessPromise,
    };
  }

  const userResult = await userResultPromise;
  if (!userResult.ok) {
    return {
      configured: statusResult.ok,
      status,
      discordLinked: true,
      discordId,
      memberState: "failed",
      profile: null,
      providers: DEFAULT_PROVIDERS.map((provider) => ({ ...provider })),
      nowPlaying: null,
      playbackState: "error",
      error: userResult.error ?? "Could not reach the bot right now.",
      discordAccess: await discordAccessPromise,
    };
  }

  const root = asRecord(userResult.data) ?? {};
  const profile = asRecord(root.profile);
  return {
    configured: statusResult.ok,
    status,
    discordLinked: true,
    discordId,
    memberState: mapMemberState(root.member_state),
    profile: profile
      ? {
          username: asString(profile.username),
          displayName: asString(profile.display_name),
        }
      : null,
    providers: mapProviders(userResult.data),
    nowPlaying: mapNowPlaying(userResult.data),
    playbackState: asString(root.playback_state) ?? "error",
    error: null,
    discordAccess: await discordAccessPromise,
  };
});

/** Starts a bot-owned OAuth flow (Spotify/GitHub) for the linked Discord user. */
export async function startBotLink(
  provider: string,
): Promise<{ authorizeUrl: string }> {
  "use server";
  const account = await requireStepUpAccount();
  if (provider !== "spotify" && provider !== "github") {
    throw new Error("Unknown provider.");
  }
  const discordId = await linkedDiscordId(account.id);
  if (!discordId) {
    throw new Error("Connect Discord before linking other accounts.");
  }
  const path = `/api/bot/users/${encodeURIComponent(discordId)}/links/${provider}/start`;
  const result = await botApi(path, { method: "POST", discordId });
  if (!result.ok) {
    throw new Error(result.error ?? "Could not start the connection.");
  }
  const authorizeUrl = asString(asRecord(result.data)?.authorize_url);
  if (!authorizeUrl) {
    throw new Error("The bot did not return an authorization URL.");
  }
  return { authorizeUrl };
}

/** Removes a bot-owned provider link for the linked Discord user. */
export async function unlinkBotLink(
  provider: string,
): Promise<{ ok: true }> {
  "use server";
  const account = await requireStepUpAccount();
  if (provider !== "spotify" && provider !== "github") {
    throw new Error("Unknown provider.");
  }
  const discordId = await linkedDiscordId(account.id);
  if (!discordId) {
    throw new Error("Connect Discord first.");
  }
  const path = `/api/bot/users/${encodeURIComponent(discordId)}/links/${provider}`;
  const result = await botApi(path, { method: "DELETE", discordId });
  if (!result.ok) {
    throw new Error(result.error ?? "Could not disconnect that account.");
  }
  return { ok: true };
}
