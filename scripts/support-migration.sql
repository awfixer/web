-- Support tickets and threaded replies (Neon Postgres).
-- Apply before deploying the Worker that serves /support and the Resend
-- inbound webhook at /api/webhooks/resend.

create table if not exists "support_ticket" (
  "id" text primary key,
  "ref" text not null,
  "user_id" text not null references "user"("id") on delete cascade,
  "reply_token" text not null,
  "subject" text not null,
  "created_at" timestamp with time zone not null default now(),
  "updated_at" timestamp with time zone not null default now()
);

create unique index if not exists "support_ticket_ref_unique"
  on "support_ticket" ("ref");
create unique index if not exists "support_ticket_reply_token_unique"
  on "support_ticket" ("reply_token");
create index if not exists "support_ticket_user_id_idx"
  on "support_ticket" ("user_id");

create table if not exists "support_message" (
  "id" text primary key,
  "ticket_id" text not null references "support_ticket"("id") on delete cascade,
  "direction" text not null,
  "body" text not null,
  "source" text not null,
  "email_message_id" text,
  "created_at" timestamp with time zone not null default now()
);

create index if not exists "support_message_ticket_id_idx"
  on "support_message" ("ticket_id");
create unique index if not exists "support_message_email_message_id_unique"
  on "support_message" ("email_message_id");
