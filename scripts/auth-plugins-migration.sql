-- Better Auth plugins migration (Neon Postgres).
-- Apply after scripts/auth-mfa-migration.sql and before deploying the Worker.
-- Covers: admin, have-i-been-pwned (no schema), email harmony, API keys,
-- one-time token (uses verification), JWT, device authorization, and
-- last login method (cookie only).

alter table "user"
  add column if not exists "role" text not null default 'user',
  add column if not exists "banned" boolean not null default false,
  add column if not exists "ban_reason" text,
  add column if not exists "ban_expires" timestamp,
  add column if not exists "normalized_email" text;

alter table "session"
  add column if not exists "impersonated_by" text;

-- Best-effort backfill for existing users matching validator.normalizeEmail:
-- lowercase, Gmail/Googlemail dots and +tags removed, googlemail.com -> gmail.com.
update "user"
set "normalized_email" = case
  when lower(split_part("email", '@', 2)) in ('gmail.com', 'googlemail.com') then
    regexp_replace(
      regexp_replace(lower(split_part("email", '@', 1)), '\+.*$', ''),
      '\.',
      '',
      'g'
    ) || '@gmail.com'
  else lower(trim("email"))
end
where "normalized_email" is null;

create unique index if not exists "user_normalized_email_unique"
  on "user" ("normalized_email");

create table if not exists "jwks" (
  "id" text primary key,
  "public_key" text not null,
  "private_key" text not null,
  "created_at" timestamp not null default now(),
  "expires_at" timestamp,
  "alg" text,
  "crv" text
);

create table if not exists "device_code" (
  "id" text primary key,
  "device_code" text not null,
  "user_code" text not null,
  "user_id" text references "user"("id") on delete cascade,
  "expires_at" timestamp not null,
  "status" text not null,
  "last_polled_at" timestamp,
  "polling_interval" integer,
  "client_id" text,
  "scope" text
);

create unique index if not exists "device_code_device_code_unique"
  on "device_code" ("device_code");
create unique index if not exists "device_code_user_code_unique"
  on "device_code" ("user_code");
create index if not exists "device_code_user_id_idx"
  on "device_code" ("user_id");

create table if not exists "apikey" (
  "id" text primary key,
  "config_id" text not null default 'default',
  "name" text,
  "start" text,
  "reference_id" text not null,
  "prefix" text,
  "key" text not null,
  "refill_interval" integer,
  "refill_amount" integer,
  "last_refill_at" timestamp,
  "enabled" boolean not null default true,
  "rate_limit_enabled" boolean not null default true,
  "rate_limit_time_window" integer not null default 60000,
  "rate_limit_max" integer not null default 60,
  "request_count" integer not null default 0,
  "remaining" integer,
  "last_request" timestamp,
  "expires_at" timestamp,
  "created_at" timestamp not null default now(),
  "updated_at" timestamp not null default now(),
  "permissions" text,
  "metadata" text
);

create index if not exists "apikey_configId_idx" on "apikey" ("config_id");
create index if not exists "apikey_referenceId_idx" on "apikey" ("reference_id");
create index if not exists "apikey_key_idx" on "apikey" ("key");
