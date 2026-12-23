import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const SERVER_NAME = "medusa-mcp";
export const SERVER_VERSION = "0.1.0";

/** The medusa-mcp/ package directory. */
export const PACKAGE_DIR = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
/** The repository root (one level above medusa-mcp/). */
export const PROJECT_ROOT = path.resolve(PACKAGE_DIR, "..");

export const TOOLSETS = [
  "orders",
  "customers",
  "products",
  "catalog",
  "inventory",
  "pricing",
  "promotions",
  "subscriptions",
  "store_credit",
  "raw",
] as const;
export type Toolset = (typeof TOOLSETS)[number];

export type MedusaConfig = {
  packageDir: string;
  projectRoot: string;
  envFile: string;
  backendUrl: string;
  apiKey: string;
  /** Optional Medusa admin user credentials. When both are set, the client uses a short-lived user JWT (needed for some plugin routes such as /admin/mpn/*). */
  adminEmail?: string;
  adminPassword?: string;
  accessClientId?: string;
  accessClientSecret?: string;
  /** When true, write tools are not registered at all. */
  readOnly: boolean;
  /** Register the generic medusa_request tool. */
  rawApi: boolean;
  /** Ask the user through MCP elicitation before destructive actions. */
  confirmDestructive: boolean;
  /** null = every toolset. */
  toolsets: Set<Toolset> | null;
  auditLog?: string;
  timeoutMs: number;
  timezone: string;
  /** Non-fatal setup warnings. */
  warnings: string[];
  /** Set when credentials are missing or invalid; tool calls fail with this message. */
  configError?: string;
};

export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    if (line.startsWith("export ")) line = line.slice(7).trim();
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      const quote = value[0];
      value = value.slice(1, -1);
      if (quote === '"') value = value.replace(/\\n/g, "\n").replace(/\\r/g, "\r").replace(/\\t/g, "\t");
    }
    out[key] = value;
  }
  return out;
}

function readBool(env: Record<string, string | undefined>, name: string, fallback: boolean): boolean {
  const value = env[name];
  if (value === undefined || value.trim() === "") return fallback;
  const normalized = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function readToolsets(raw: string | undefined): { toolsets: Set<Toolset> | null; error?: string } {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value || value === "all") return { toolsets: null };
  const names = value.split(",").map((item) => item.trim()).filter(Boolean);
  const unknown = names.filter((name) => !(TOOLSETS as readonly string[]).includes(name));
  if (unknown.length) {
    return {
      toolsets: null,
      error: `Unknown MEDUSA_MCP_TOOLSETS: ${unknown.join(", ")}. Available: ${TOOLSETS.join(", ")}.`,
    };
  }
  return { toolsets: new Set(names as Toolset[]) };
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): MedusaConfig {
  const envFile = env.MEDUSA_MCP_ENV_FILE
    ? (path.isAbsolute(env.MEDUSA_MCP_ENV_FILE) ? env.MEDUSA_MCP_ENV_FILE : path.resolve(PACKAGE_DIR, env.MEDUSA_MCP_ENV_FILE))
    : path.join(PACKAGE_DIR, ".env");

  let fileEnv: Record<string, string> = {};
  if (fs.existsSync(envFile)) {
    try {
      fileEnv = parseEnvText(fs.readFileSync(envFile, "utf8"));
    } catch (error) {
      fileEnv = {};
      // Reported below through the merged environment; read failures are surfaced by check.ts.
      console.error(`[medusa-mcp] Could not read env file ${envFile}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // Process/client environment wins over the gitignored file.
  const merged: Record<string, string | undefined> = { ...fileEnv, ...env };

  const errors: string[] = [];
  const warnings: string[] = [];

  const rawBackendUrl = (merged.MEDUSA_BACKEND_URL ?? "").trim() || "http://localhost:9000";
  let backendUrl = rawBackendUrl.replace(/\/+$/, "");
  try {
    const parsed = new URL(backendUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("unsupported protocol");
    if (parsed.search || parsed.hash) throw new Error("query/hash not allowed");
    backendUrl = parsed.toString().replace(/\/+$/, "");
  } catch {
    errors.push(`MEDUSA_BACKEND_URL must be an http(s) URL, got "${rawBackendUrl}".`);
  }

  const apiKey = (merged.MEDUSA_API_KEY ?? "").trim();
  const apiKeyInvalid = Boolean(apiKey) && (!apiKey.startsWith("sk_") || apiKey.startsWith("pk_"));
  if (apiKey.startsWith("pk_")) {
    errors.push(
      "MEDUSA_API_KEY is a publishable key (pk_...), which only works with the Store API. Create and use a secret API key (sk_...).",
    );
  } else if (apiKey && !apiKey.startsWith("sk_")) {
    errors.push("MEDUSA_API_KEY must be a Medusa v2 secret API key starting with sk_.");
  }

  const adminEmail = (merged.MEDUSA_ADMIN_EMAIL ?? "").trim() || undefined;
  const adminPassword = merged.MEDUSA_ADMIN_PASSWORD ? merged.MEDUSA_ADMIN_PASSWORD : undefined;
  const hasAdminCredentials = Boolean(adminEmail && adminPassword);
  const hasPartialAdminCredentials = Boolean(adminEmail) !== Boolean(adminPassword);
  if (hasPartialAdminCredentials) {
    if (!apiKeyInvalid) {
      warnings.push("Set both MEDUSA_ADMIN_EMAIL and MEDUSA_ADMIN_PASSWORD, or neither; admin JWT auth is disabled.");
    }
  }
  if (!apiKey && !hasAdminCredentials) {
    errors.push(
      "MEDUSA_API_KEY is not set (and MEDUSA_ADMIN_EMAIL/MEDUSA_ADMIN_PASSWORD are not both set). " +
        "Create a secret API key (sk_...) in Medusa Admin → Settings → Developer → Secret API Keys and add it to medusa-mcp/.env (gitignored) or the environment.",
    );
  }

  const accessClientId = (merged.CF_ACCESS_CLIENT_ID ?? "").trim() || undefined;
  const accessClientSecret = (merged.CF_ACCESS_CLIENT_SECRET ?? "").trim() || undefined;
  if (Boolean(accessClientId) !== Boolean(accessClientSecret)) {
    warnings.push("Set both CF_ACCESS_CLIENT_ID and CF_ACCESS_CLIENT_SECRET, or neither; Cloudflare Access needs the pair.");
  }

  const rawTimeout = Number(merged.MEDUSA_MCP_TIMEOUT_MS ?? 20_000);
  let timeoutMs = Number.isFinite(rawTimeout) && rawTimeout >= 1_000 ? Math.floor(rawTimeout) : 20_000;
  if (timeoutMs !== rawTimeout) warnings.push(`Invalid MEDUSA_MCP_TIMEOUT_MS; using ${timeoutMs} ms.`);
  timeoutMs = Math.min(timeoutMs, 120_000);

  let timezone = (merged.MEDUSA_MCP_TIMEZONE ?? merged.REPORT_TIMEZONE ?? "UTC").trim() || "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: timezone }).format(new Date());
  } catch {
    warnings.push(`Unknown timezone "${timezone}"; using UTC.`);
    timezone = "UTC";
  }

  const { toolsets, error: toolsetsError } = readToolsets(merged.MEDUSA_MCP_TOOLSETS);
  if (toolsetsError) errors.push(toolsetsError);

  const rawAuditLog = (merged.MEDUSA_MCP_AUDIT_LOG ?? "").trim();
  const auditLog = rawAuditLog ? (path.isAbsolute(rawAuditLog) ? rawAuditLog : path.resolve(PACKAGE_DIR, rawAuditLog)) : undefined;

  return {
    packageDir: PACKAGE_DIR,
    projectRoot: PROJECT_ROOT,
    envFile,
    backendUrl,
    apiKey,
    adminEmail: hasAdminCredentials ? adminEmail : undefined,
    adminPassword: hasAdminCredentials ? adminPassword : undefined,
    accessClientId,
    accessClientSecret,
    readOnly: readBool(merged, "MEDUSA_MCP_READ_ONLY", false),
    rawApi: readBool(merged, "MEDUSA_MCP_RAW_API", true),
    confirmDestructive: readBool(merged, "MEDUSA_MCP_CONFIRM_DESTRUCTIVE", true),
    toolsets,
    auditLog,
    timeoutMs,
    timezone,
    warnings,
    configError: errors.length ? errors.join(" ") : undefined,
  };
}
