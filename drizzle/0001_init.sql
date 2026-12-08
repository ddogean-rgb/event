-- 0001_init.sql — "event" marketplace schema (Postgres / Supabase)
--
-- ADDITIVE-ONLY migration for the EXISTING Supabase project
-- "ddogean@gmail.com's Project" (cgahusgbqeyfowghvvnn, org "event-app").
-- The project already contains 7 tables from an earlier attempt
-- (bookings, listings, messages, notifications, profiles, reviews,
-- support_requests) with 3 listings and 1 supplier profile.
--
-- Rules followed here (see server/src/SCHEMA_NOTES.md):
--   * NEVER DROP TABLE, never DELETE FROM pre-existing data.
--   * CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS only.
--   * NO foreign-key constraints: the live tables' id types are UNVERIFIED
--     (e.g. listings.id may be uuid, not integer) and an FK would fail the
--     migration or block inserts. Relations are declared in Drizzle only.
--   * Timestamps are BIGINT milliseconds; money is INTEGER cents.
--   * Pre-existing columns the backend does not know about (profiles.cnpj,
--     profiles.stripe_account_id, profiles.stripe_onboarded, …) are left
--     exactly as they are.
--
-- BEFORE running: work through the RECONCILIATION CHECKLIST in
-- server/src/SCHEMA_NOTES.md against the live project. If a reused table
-- uses different column names/types than assumed here, fix the Drizzle
-- schema + actions FIRST — this migration will not repair it.

-- ============ Reused tables (already exist; only add missing columns) ============

CREATE TABLE IF NOT EXISTS "profiles" (
  "id" text PRIMARY KEY,
  "email" text NOT NULL,
  "name" text NOT NULL,
  "phone" text,
  "account_type" text NOT NULL DEFAULT 'cliente',
  "email_verified_at" bigint,
  "created_at" bigint NOT NULL
);
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "email" text;
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "name" text;
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "phone" text;
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "account_type" text DEFAULT 'cliente';
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "email_verified_at" bigint;
ALTER TABLE "profiles" ADD COLUMN IF NOT EXISTS "created_at" bigint;

CREATE TABLE IF NOT EXISTS "listings" (
  "id" serial PRIMARY KEY,
  "company_id" integer NOT NULL,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "kind" text NOT NULL,
  "price_cents" integer NOT NULL,
  "unit" text NOT NULL,
  "city" text NOT NULL,
  "neighborhood" text,
  "lat_x1e6" integer,
  "lng_x1e6" integer,
  "image_key" text,
  "gallery" text NOT NULL DEFAULT '',
  "cancellation_policy" text NOT NULL DEFAULT '',
  "description" text NOT NULL,
  "occasions" text NOT NULL DEFAULT '',
  "featured" integer NOT NULL DEFAULT 0,
  "created_at" bigint NOT NULL
);
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "company_id" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "title" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "category" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "kind" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "price_cents" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "unit" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "city" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "neighborhood" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "lat_x1e6" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "lng_x1e6" integer;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "image_key" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "gallery" text DEFAULT '';
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "cancellation_policy" text DEFAULT '';
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "description" text;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "occasions" text DEFAULT '';
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "featured" integer DEFAULT 0;
ALTER TABLE "listings" ADD COLUMN IF NOT EXISTS "created_at" bigint;

CREATE TABLE IF NOT EXISTS "bookings" (
  "id" serial PRIMARY KEY,
  "user_id" text,
  "listing_id" integer NOT NULL,
  "event_date" text NOT NULL,
  "start_time" text NOT NULL,
  "guests" integer NOT NULL,
  "status" text NOT NULL DEFAULT 'confirmado',
  "created_at" bigint NOT NULL
);
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "user_id" text;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "listing_id" integer;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "event_date" text;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "start_time" text;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "guests" integer;
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "status" text DEFAULT 'confirmado';
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "created_at" bigint;

CREATE TABLE IF NOT EXISTS "messages" (
  "id" serial PRIMARY KEY,
  "conversation_id" integer NOT NULL,
  "sender" text NOT NULL,
  "text" text NOT NULL,
  "created_at" bigint NOT NULL
);
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "conversation_id" integer;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "sender" text;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "text" text;
ALTER TABLE "messages" ADD COLUMN IF NOT EXISTS "created_at" bigint;

CREATE TABLE IF NOT EXISTS "reviews" (
  "id" serial PRIMARY KEY,
  "listing_id" integer NOT NULL,
  "author_name" text NOT NULL,
  "rating" integer NOT NULL,
  "comment" text NOT NULL,
  "created_at" bigint NOT NULL
);
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "listing_id" integer;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "author_name" text;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "rating" integer;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "comment" text;
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "created_at" bigint;

-- ============ New tables (event marketplace) ============

CREATE TABLE IF NOT EXISTS "companies" (
  "id" serial PRIMARY KEY,
  "name" text NOT NULL,
  "category" text NOT NULL,
  "city" text NOT NULL,
  "neighborhood" text,
  "verified" integer NOT NULL DEFAULT 0,
  "cancellation_policy" text NOT NULL DEFAULT '',
  "description" text NOT NULL,
  "rating_x10" integer NOT NULL DEFAULT 50,
  "reviews_count" integer NOT NULL DEFAULT 0,
  "plan" text NOT NULL DEFAULT 'none',
  "plan_expires_at" bigint,
  "owner_id" text,
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "subscriptions" (
  "id" serial PRIMARY KEY,
  "company_id" integer NOT NULL,
  "user_id" text,
  "plan" text NOT NULL,
  "price_cents" integer NOT NULL,
  "payment_method" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pago',
  "starts_at" bigint NOT NULL,
  "expires_at" bigint NOT NULL,
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "orders" (
  "id" serial PRIMARY KEY,
  "user_id" text,
  "subtotal_cents" integer NOT NULL,
  "fee_cents" integer NOT NULL,
  "total_cents" integer NOT NULL,
  "payment_method" text NOT NULL,
  "status" text NOT NULL DEFAULT 'pago',
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "order_items" (
  "id" serial PRIMARY KEY,
  "order_id" integer NOT NULL,
  "listing_id" integer NOT NULL,
  "title" text NOT NULL,
  "qty" integer NOT NULL,
  "unit_price_cents" integer NOT NULL,
  "event_date" text
);

CREATE TABLE IF NOT EXISTS "cart_items" (
  "id" serial PRIMARY KEY,
  "user_id" text,
  "listing_id" integer NOT NULL,
  "qty" integer NOT NULL DEFAULT 1,
  "event_date" text,
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "favorites" (
  "id" serial PRIMARY KEY,
  "user_id" text,
  "listing_id" integer NOT NULL,
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "blocked_dates" (
  "id" serial PRIMARY KEY,
  "listing_id" integer NOT NULL,
  "date" text NOT NULL,
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "conversations" (
  "id" serial PRIMARY KEY,
  "user_id" text,
  "company_id" integer NOT NULL,
  "listing_id" integer,
  "created_at" bigint NOT NULL
);

-- Kept for compatibility with the prototype's 14 tables; UNUSED at runtime
-- (Supabase JWTs replace DB sessions).
CREATE TABLE IF NOT EXISTS "sessions" (
  "id" serial PRIMARY KEY,
  "token" text NOT NULL,
  "user_id" text NOT NULL,
  "created_at" bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS "email_otp_attempts" (
  "id" serial PRIMARY KEY,
  "email" text NOT NULL,
  "attempts" integer NOT NULL DEFAULT 0,
  "last_sent_at" bigint,
  "window_started_at" bigint
);

-- ============ Indexes (all IF NOT EXISTS) ============

CREATE UNIQUE INDEX IF NOT EXISTS "profiles_email_unique" ON "profiles" ("email");
CREATE INDEX IF NOT EXISTS "companies_owner_id_idx" ON "companies" ("owner_id");
CREATE INDEX IF NOT EXISTS "subscriptions_company_id_idx" ON "subscriptions" ("company_id");
CREATE INDEX IF NOT EXISTS "subscriptions_user_id_idx" ON "subscriptions" ("user_id");
CREATE INDEX IF NOT EXISTS "listings_company_id_idx" ON "listings" ("company_id");
CREATE INDEX IF NOT EXISTS "listings_category_idx" ON "listings" ("category");
CREATE INDEX IF NOT EXISTS "cart_items_user_id_idx" ON "cart_items" ("user_id");
CREATE INDEX IF NOT EXISTS "bookings_listing_id_idx" ON "bookings" ("listing_id");
CREATE INDEX IF NOT EXISTS "bookings_user_id_idx" ON "bookings" ("user_id");
CREATE INDEX IF NOT EXISTS "orders_user_id_idx" ON "orders" ("user_id");
CREATE INDEX IF NOT EXISTS "order_items_order_id_idx" ON "order_items" ("order_id");
CREATE INDEX IF NOT EXISTS "conversations_user_id_idx" ON "conversations" ("user_id");
CREATE INDEX IF NOT EXISTS "messages_conversation_id_idx" ON "messages" ("conversation_id");
CREATE INDEX IF NOT EXISTS "reviews_listing_id_idx" ON "reviews" ("listing_id");
CREATE INDEX IF NOT EXISTS "favorites_user_id_idx" ON "favorites" ("user_id");
CREATE UNIQUE INDEX IF NOT EXISTS "favorites_user_listing_unique" ON "favorites" ("user_id", "listing_id");
CREATE UNIQUE INDEX IF NOT EXISTS "blocked_dates_listing_date_unique" ON "blocked_dates" ("listing_id", "date");
CREATE UNIQUE INDEX IF NOT EXISTS "email_otp_attempts_email_unique" ON "email_otp_attempts" ("email");

-- A confirmed booking holds its date: two confirmed bookings for the same
-- listing + date can never coexist, even under concurrency. Cancelled
-- bookings don't block the date. (Partial unique index — the DB-level
-- backstop for the transactional availability check in checkout.)
CREATE UNIQUE INDEX IF NOT EXISTS "bookings_confirmed_unique"
  ON "bookings" ("listing_id", "event_date") WHERE "status" = 'confirmado';
