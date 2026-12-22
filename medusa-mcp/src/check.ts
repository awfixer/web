#!/usr/bin/env bun
import { loadConfig } from "./config.js";
import { MedusaClient } from "./medusa.js";
import { cfgSummary } from "./tools/summary.js";

const cfg = loadConfig();
const summary = cfgSummary(cfg);
console.log("Configuration:", JSON.stringify(summary, null, 2));
for (const warning of cfg.warnings) console.log("Warning:", warning);
if (cfg.configError) {
  console.error("Not configured:", cfg.configError);
  process.exit(1);
}

try {
  const store = await new MedusaClient(cfg).get("/admin/stores", { fields: "id,name,default_region_id", limit: 1 });
  console.log("Backend reachable. First store:", JSON.stringify(store.stores?.[0] ?? null));
  console.log("Stores returned:", store.count ?? store.stores?.length ?? 0);
} catch (error) {
  console.error("Backend check failed:", error instanceof Error ? error.message : String(error));
  process.exit(1);
}
