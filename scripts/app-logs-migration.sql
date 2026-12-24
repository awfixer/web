-- Central raw application logs database (Neon database `logs`).
-- Apply with: psql "$LOGS_DATABASE_URL" -f scripts/app-logs-migration.sql

CREATE TABLE IF NOT EXISTS app_logs (
  id bigserial PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  service text NOT NULL,
  environment text NOT NULL DEFAULT 'production',
  release text,
  level text NOT NULL,
  message text NOT NULL,
  fields jsonb NOT NULL DEFAULT '{}'::jsonb,
  url text,
  method text,
  request_id text,
  ray_id text,
  trace_id text
);

CREATE INDEX IF NOT EXISTS app_logs_ts_idx ON app_logs (ts DESC);
CREATE INDEX IF NOT EXISTS app_logs_service_ts_idx ON app_logs (service, ts DESC);
CREATE INDEX IF NOT EXISTS app_logs_level_ts_idx ON app_logs (level, ts DESC);
