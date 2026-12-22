-- Auth MFA/passkey migration (Neon Postgres).
-- Apply before deploying the Worker that reads these columns/table.

alter table "user"
  add column if not exists "mfa_reminder_sent_at" timestamp;

alter table "session"
  add column if not exists "mfa_verified" boolean not null default false;

create table if not exists "passkey" (
  "id" text primary key,
  "name" text,
  "public_key" text not null,
  "user_id" text not null references "user"("id") on delete cascade,
  "credential_id" text not null,
  "counter" integer not null,
  "device_type" text not null,
  "backed_up" boolean not null,
  "transports" text,
  "created_at" timestamp not null default now(),
  "aaguid" text
);

create index if not exists "passkey_userId_idx" on "passkey" ("user_id");
create index if not exists "passkey_credentialID_idx" on "passkey" ("credential_id");
