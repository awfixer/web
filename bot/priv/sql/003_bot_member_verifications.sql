-- Pending-verification state for the Discord subscriber server kick policy
-- (Neon Postgres database `kingdombot`).
-- Apply with: psql "$DATABASE_URL" -f priv/sql/003_bot_member_verifications.sql

CREATE TABLE IF NOT EXISTS bot_member_verifications (
  guild_id bigint NOT NULL,
  user_id bigint NOT NULL,
  pending_since timestamptz NOT NULL DEFAULT now(),
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (guild_id, user_id)
);

CREATE INDEX IF NOT EXISTS bot_member_verifications_due_idx
  ON bot_member_verifications (guild_id, pending_since)
  WHERE verified_at IS NULL;
