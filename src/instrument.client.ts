// Browser-side telemetry setup (wired through `start.clientSetup` in
// vite.config.ts). The Better Stack JavaScript tag itself is inlined in
// src/Document.tsx; this installs the early error buffer before hydration so
// caught/Solid-boundary errors during startup are not lost before the tag's
// SDK is ready.
import { initBetterStackClient } from "./lib/betterstack-client";

initBetterStackClient();
