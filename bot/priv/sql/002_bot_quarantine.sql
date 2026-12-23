-- Shared quarantine state for Kingdombot (Neon Postgres database `kingdombot`).
-- Apply with: psql "$DATABASE_URL" -f priv/sql/002_bot_quarantine.sql

CREATE TABLE IF NOT EXISTS bot_quarantines (
  guild_id bigint NOT NULL,
  user_id bigint NOT NULL,
  previous_roles bigint[] NOT NULL DEFAULT '{}',
  quarantine_role_id bigint NOT NULL,
  reason text,
  quarantined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, user_id)
);
