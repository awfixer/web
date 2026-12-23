-- Shared state for Kingdombot (Neon Postgres database `kingdombot`).
-- Apply with: psql "$DATABASE_URL" -f priv/sql/001_bot_state.sql

CREATE TABLE IF NOT EXISTS bot_accounts (
  user_id text NOT NULL,
  provider text NOT NULL CHECK (provider IN ('spotify', 'github')),
  link jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, provider)
);

CREATE TABLE IF NOT EXISTS bot_sticky_roles (
  guild_id bigint NOT NULL,
  role_id bigint NOT NULL,
  user_id bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, role_id, user_id)
);
