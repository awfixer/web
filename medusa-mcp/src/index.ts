#!/usr/bin/env bun
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "./config.js";
import { MedusaClient } from "./medusa.js";
import { createServer } from "./server.js";

async function main() {
  const cfg = loadConfig();
  for (const warning of cfg.warnings) console.error(`[medusa-mcp] ${warning}`);
  if (cfg.configError) console.error(`[medusa-mcp] configuration problem: ${cfg.configError}`);

  const server = createServer(new MedusaClient(cfg), cfg);
  await server.connect(new StdioServerTransport());
  console.error(
    `[medusa-mcp] stdio ready – backend ${cfg.backendUrl}${cfg.readOnly ? " (read-only)" : ""}${cfg.configError ? " (not configured)" : ""}`,
  );
}

main().catch((error) => {
  console.error("[medusa-mcp] fatal:", error);
  process.exit(1);
});
