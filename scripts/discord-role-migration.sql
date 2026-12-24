-- Discord Linked Roles verification state (Neon database `neondb`).
-- Apply with: psql "$DATABASE_URL" -f scripts/discord-role-migration.sql

CREATE TABLE IF NOT EXISTS discord_role_connections (
  discord_id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  access_token text NOT NULL,
  refresh_token text,
  token_expires_at timestamptz NOT NULL,
  scope text NOT NULL DEFAULT '',
  platform_username text,
  tier_rank integer NOT NULL DEFAULT 0,
  verified boolean NOT NULL DEFAULT false,
  role_synced_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS discord_role_connections_user_id_idx
  ON discord_role_connections (user_id);
CREATE INDEX IF NOT EXISTS discord_role_connections_updated_at_idx
  ON discord_role_connections (updated_at);
