// One naming rule for Better Stack's `environment` field across the Worker's
// error SDK (src/instrument.server.ts) and its OTLP metrics exporter
// (src/server/telemetry.ts). An explicit BETTERSTACK_ENVIRONMENT always wins;
// otherwise the auth origin's scheme is the tell — a deployed origin serves
// https, a local dev server does not.

export function betterStackEnvironmentName(
  configured: string | undefined,
  authUrl: string | undefined,
): string {
  if (configured) return configured;
  return authUrl?.startsWith("https://") ? "production" : "development";
}
