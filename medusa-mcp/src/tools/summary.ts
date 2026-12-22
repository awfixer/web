import type { MedusaConfig } from "../config.js";
import { SERVER_NAME, SERVER_VERSION, TOOLSETS } from "../config.js";

/** Safe server/config summary – never includes the API key or Access secret. */
export function cfgSummary(cfg: MedusaConfig) {
  return {
    name: SERVER_NAME,
    version: SERVER_VERSION,
    backend_url: cfg.backendUrl,
    auth_mode: cfg.adminEmail && cfg.adminPassword ? "admin-jwt" : "api-key",
    read_only: cfg.readOnly,
    raw_api: cfg.rawApi,
    confirm_destructive: cfg.confirmDestructive,
    toolsets: cfg.toolsets ? [...cfg.toolsets] : [...TOOLSETS],
    timezone: cfg.timezone,
    cloudflare_access: Boolean(cfg.accessClientId && cfg.accessClientSecret),
    configured: !cfg.configError,
    warnings: cfg.warnings.length ? cfg.warnings : undefined,
  };
}
