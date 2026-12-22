-- Auth step-up migration (Neon Postgres).
-- Apply before deploying the Worker that reads session.step_up_at.
-- Entering accounts.acw.rest or dash.acw.rest requires a recent passkey
-- assertion; the timestamp is written when a passkey sign-in or verification
-- creates a session.

alter table "session"
  add column if not exists "step_up_at" timestamp;
