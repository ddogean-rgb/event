# Schema notes — "event" backend vs the existing Supabase project

Target project: **"ddogean@gmail.com's Project"** (`cgahusgbqeyfowghvvnn`,
org `event-app`, region us-west-2 / Oregon, Free Plan). It was paused, then
resumed. It already contains 7 tables in schema `public` from an earlier
attempt (before the "event" prototype):

| Table | Rows | Notes |
|---|---|---|
| `bookings` | 0 | reused |
| `listings` | 3 | reused — see below |
| `messages` | 0 | reused |
| `notifications` | 0 | **untouched, not used by this backend** |
| `profiles` | 1 | reused as the app users table — see below |
| `reviews` | 0 | reused |
| `support_requests` | 0 | **untouched, not used by this backend** |

The 3 pre-existing listings are **"Terraço Skyline ao Pôr do Sol"**,
**"Buffet Gastronômico Premium"** and **"DJ + Som & Iluminação"**. The 1
pre-existing profile is a supplier created 2026-09-29 (full_name
"Geanluca", role "fornecedor", has `cnpj`, `stripe_account_id`,
`stripe_onboarded` columns). **All of them were left untouched** — no row
was read, changed or deleted by this backend work, and the migration
never deletes data. Full pre-migration record:
`backups/2026-12-08-pre-migration.json`. **Geanluca still has to confirm
whether the 3 listings and the 1 profile are his and should be kept,
adapted, or removed.** Until he decides, the backend treats them as
ordinary data:

- The 3 listings have no `company_id` pointing at an `event` company (the
  column is added by the migration as nullable, and stays NULL for them).
  `getCatalog` skips listings whose company is unknown, so they do **not**
  appear in the marketplace until they are linked to a company (or the
  owner decides otherwise). They are still visible via direct
  `getAvailability` / `getListingReviews` calls by id. If a listing is
  linked later, the app falls back to the live columns for the fields it
  lacks: `price_amount` → price, `location` → city, `rating`/`reviews` →
  displayed rating/count, kind defaults to `aluguel`, unit to
  `por evento`. Their `image` (Unsplash URL) is NOT surfaced — the
  client resolves `image_key` through its own IMAGES map.
- The 1 profile keeps its `cnpj` / `stripe_*` columns: the Drizzle schema
  does not declare them, so backend inserts/updates never write them.
  Its `role` is `fornecedor`, which the app reads as account type
  `empresa` (see `mapRole` in `server/src/actions.ts`).
  **LIMIT (verified 2026-12-08): the live `profiles` table has NO `email`
  column, so the 2026-09-29 row has email NULL after the migration adds
  the column. The merge-by-email rule in `upsertProfileFromAuth`
  therefore CANNOT find it — when Geanluca signs in, a NEW profile row
  is created for his Auth id and the old row stays untouched. That is
  safe, but the old row is not automatically merged; Geanluca still
  decides its fate.**

## Reused tables — VERIFIED live schema (2026-12-08, Supabase SQL editor)

The column lists below are **verified facts**, not assumptions. The
previous version of this file assumed the prototype's columns; those
assumptions were WRONG for all 5 reused tables and have been corrected
in `server/src/schema.ts`, `server/src/actions.ts`,
`drizzle/0001_init.sql` and `server/src/seed.ts`.

| Live table | Verified columns (NOT NULL marked) |
|---|---|
| `profiles` | `id` uuid PK (FK → auth.users), `role` text **NOT NULL**, `created_at` timestamptz **NOT NULL**, `full_name` text, `cnpj` text, `stripe_account_id` text, `stripe_onboarded` boolean **NOT NULL**. NO `email` / `phone` / `account_type` / `email_verified_at` — added by the migration as nullable. |
| `listings` | `id` bigint PK, `created_at` timestamptz **NOT NULL**, `title` text, `location` text, `category` text, `price` text, `rating` double precision, `reviews` bigint, `image` text, `description` text, `owner_id` uuid FK→profiles, `latitude` double precision, `longitude` double precision, `price_amount` numeric. NO `company_id` / `kind` / `price_cents` / `unit` / `city` / `neighborhood` / `lat_x1e6` / `lng_x1e6` / `image_key` / `gallery` / `occasions` / `featured` / `cancellation_policy` — added by the migration as nullable. |
| `bookings` | `id` bigint PK, `user_id` uuid **NOT NULL**, `listing_id` bigint **NOT NULL**, `status` text **NOT NULL**, `created_at` timestamptz **NOT NULL**, `event_date` date, `paid` boolean **NOT NULL**, `stripe_session_id` text. NO `start_time` / `guests` — added by the migration as nullable. |
| `messages` | `id` bigint PK, `booking_id` bigint **NOT NULL**, `sender_id` uuid **NOT NULL**, `content` text **NOT NULL**, `created_at` timestamptz **NOT NULL**. NO `conversation_id` / `sender` / `text` — `conversation_id` added by the migration as nullable; `booking_id` relaxed to nullable (see below). |
| `reviews` | `id` bigint PK, `booking_id` bigint **NOT NULL**, `listing_id` bigint **NOT NULL**, `user_id` uuid **NOT NULL**, `rating` integer **NOT NULL**, `comment` text, `created_at` timestamptz **NOT NULL**. NO `author_name` — added by the migration as nullable; `booking_id` and `user_id` relaxed to nullable (see below). |

### How the backend maps to the verified schema

- **profiles**: `id` is uuid (Supabase Auth user id). `full_name` is the
  display name; `role` is the account type (`cliente` / `empresa`, with
  the pre-existing `fornecedor` read as `empresa`). `email`, `phone`,
  `email_verified_at` are added by the migration (nullable) and written
  by `upsertProfileFromAuth`. `role` is never overwritten by the
  backend, so a re-keyed supplier keeps `fornecedor`. `created_at` is
  timestamptz (Drizzle `timestamp`, `Date` in code).
- **listings**: `id` is bigint with identity (auto-increment). `company_id`
  is nullable integer (old rows: NULL). `price_cents` / `kind` / `unit` /
  `city` / `neighborhood` / `image_key` / `gallery` / `occasions` /
  `featured` / `cancellation_policy` are the app's source of truth,
  added by the migration. `price_amount` (numeric reais), `location`,
  `rating`, `reviews` are read-only fallbacks for old rows.
  `latitude`/`longitude` are DOUBLE PRECISION degrees (not micro-degree
  integers — the seed divides the prototype's micro-degrees by 1e6).
  `owner_id` is written by `createListing` (= the creating user).
  `created_at` is timestamptz.
- **bookings**: `id` bigint identity; `user_id` uuid NOT NULL (always
  supplied by checkout); `listing_id` bigint NOT NULL; `event_date` is
  a `date` column (Drizzle returns the `YYYY-MM-DD` string);
  `start_time` / `guests` added by the migration; `paid` boolean NOT
  NULL is set to `true` by checkout (orders are simulated as paid);
  `stripe_session_id` is never written. `created_at` is timestamptz.
- **messages**: `id` bigint identity; `sender_id` is the author's
  profile id (the user for "eu", the company owner for "empresa"
  replies); `content` is the message text; `conversation_id` added by
  the migration. `booking_id` is relaxed to nullable by the migration:
  the app chat is per-conversation and users chat BEFORE booking, so
  often no real booking exists to link — supplying one is impossible
  and fabricating one is forbidden. The app writes the real booking id
  whenever the user already has a booking for the conversation's
  listing (`bookingIdForChat`). `created_at` is timestamptz.
- **reviews**: `id` bigint identity; `author_name` added by the
  migration; `comment` kept as written. `booking_id` and `user_id` are
  relaxed to nullable by the migration: reviews are public — the
  reviewer may be anonymous and may have no booking — so supplying
  them is impossible. The app writes the real values whenever the
  reviewer is authenticated and/or has a booking (`bookingIdForChat`).
  `created_at` is timestamptz.

### The three NOT NULL relaxations (the migration's only exception)

`drizzle/0001_init.sql` is additive-only EXCEPT for three
`ALTER COLUMN … DROP NOT NULL` statements: `messages.booking_id`,
`reviews.booking_id`, `reviews.user_id`. Each is justified above
(supplying a real value is impossible in the general case), loses no
data, touches no foreign key and drops no column. If the operator
prefers not to relax them, chat and public reviews will fail on
insert (`null value violates not-null constraint`) — the relaxations
must be applied for the app to work end to end.

## Added tables (did not exist in the project)

| Table | Purpose |
|---|---|
| `companies` | Marketplace companies. `owner_id` (uuid, nullable) = owning app user (`profiles.id`). `plan` / `plan_expires_at` drive the no-fee rule. |
| `subscriptions` | Plan purchases (`semestral` R$ 1.997 / `anual` R$ 2.997). `user_id` (uuid) + `company_id`. |
| `orders` | Checkout orders (`subtotal_cents`, `fee_cents`, `total_cents`, `payment_method` pix/cartao). `user_id` (uuid). |
| `order_items` | Line items of an order (title/qty/unit price/event date snapshot). `listing_id` bigint. |
| `cart_items` | Per-user cart. `user_id` (uuid) + `listing_id` (bigint) + `event_date`. |
| `favorites` | Per-user favorites. `user_id` (uuid) + `listing_id` (bigint, unique together). |
| `blocked_dates` | Dates a company blocks on a listing. Unique (`listing_id`, `date`). `listing_id` bigint. |
| `conversations` | Per-user chats with companies. `user_id` (uuid) + `company_id` + `listing_id` (bigint). |
| `sessions` | Kept only for compatibility with the prototype's table list; **unused** at runtime (Supabase JWTs replace DB sessions). `user_id` uuid. |
| `email_otp_attempts` | Resend-cooldown state: `email`, `last_sent_at` (bigint ms). Drives the 60 s cooldown on `resendVerificationEmail`. Legacy `attempts` / `window_started_at` columns are kept for compatibility but no longer used (link flow — no code to count attempts for). |

All `user_id` / `owner_id` columns are uuid (matching `profiles.id`);
all `listing_id` columns are bigint (matching `listings.id`).
`companies.id` stays integer (serial); `listings.company_id` is integer.

## Migrations are additive-only (except the three relaxations above)

`drizzle/0001_init.sql` contains **no** `DROP TABLE`, `DROP COLUMN`,
`DELETE`, `TRUNCATE` or destructive `ALTER`. It uses only:

- `CREATE TABLE IF NOT EXISTS` (full definition, used only when the table
  does not exist yet),
- `ALTER TABLE … ADD COLUMN IF NOT EXISTS` (adds each backend column the
  reused tables lack, as nullable — never `NOT NULL` on existing data),
- `CREATE [UNIQUE] INDEX IF NOT EXISTS`,
- the three `ALTER COLUMN … DROP NOT NULL` relaxations documented above.

**No foreign-key constraints are emitted.** Drizzle `references()` in
`server/src/schema.ts` only documents intent and drives `relations()`;
the database does not enforce them beyond what Supabase already
created. Application code enforces ownership and existence checks
instead (404 when a referenced company / listing / conversation does
not belong to the caller).

The partial unique index `bookings_confirmed_unique` on
`(listing_id, event_date) WHERE status = 'confirmado'` is the DB-level
backstop for the transactional availability check in `checkout` — it makes
a double-booking impossible even under concurrency. (`event_date` is a
`date` column; the index works the same.)

## RLS note

- The **backend connects via `DATABASE_URL`** (direct Postgres through the
  `pg` Pool). Direct Postgres connections **bypass Row Level Security**,
  so RLS policies on the existing tables do **not** block the backend.
  All authorization is enforced in the backend code (per-user scoping +
  server-side email-verification checks).
- The **client uses the anon key** (`SUPABASE_ANON_KEY`), so **RLS applies
  to any direct client query** against these tables. The client is not
  supposed to query the tables directly — it goes through `POST
  /api/actions` — but if any direct client query is added later, its RLS
  policies must allow it, or it will fail. Do not "fix" that by disabling
  RLS or by shipping the service-role key to the client.

## PRE-RUN CHECKS — run in the Supabase SQL editor before applying the migration

The schema is now verified, but these checks still apply at run time.
**Do not run the migration until every item is confirmed.**

```sql
-- 0. Backup first: Supabase dashboard → Database → Backups (or pg_dump).
--    The pre-migration record is backups/2026-12-08-pre-migration.json.

-- 1. Id defaults: inserts rely on auto-increment for the reused tables.
--    Each must return a nextval/identity default; if any returns NULL,
--    add the identity BEFORE running the migration, e.g.:
--    ALTER TABLE listings ALTER COLUMN id
--      ADD GENERATED BY DEFAULT AS IDENTITY;
SELECT table_name, column_name, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN ('profiles','listings','bookings','messages','reviews')
  AND column_name = 'id';

-- 2. The 3 listings and 1 profile are still there, unchanged
--    (email does not exist yet — it is added by the migration):
SELECT id, title, company_id FROM listings ORDER BY id;
SELECT id, full_name, role FROM profiles;

-- 3. No other application is writing to these tables concurrently.
-- 4. Confirm the live tables still match the verified table above:
SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns WHERE table_schema = 'public'
AND table_name IN ('profiles','listings','bookings','messages','reviews')
ORDER BY table_name, ordinal_position;

-- 5. After migration, run SELECT spot-checks: the 3 listings and the
--    1 profile are still there, byte-identical, and the new columns
--    exist (company_id/kind/price_cents/unit/city on listings;
--    email/full_name/phone/role/email_verified_at on profiles;
--    start_time/guests on bookings; conversation_id on messages;
--    author_name on reviews; booking_id/user_id now nullable on
--    messages/reviews). New tables exist: companies, subscriptions,
--    orders, order_items, cart_items, favorites, blocked_dates,
--    conversations, sessions, email_otp_attempts.
-- 6. After migration, the app still shows "Não foi possível carregar
--    os anúncios" until companies/listings are created in the app —
--    the 3 old listings stay hidden (company_id NULL) by design.
```

### Reconciliation status (2026-12-08)

- [x] `profiles` — verified: id uuid, role text NOT NULL, created_at
      timestamptz NOT NULL, full_name, cnpj, stripe_account_id,
      stripe_onboarded. NO email/phone/account_type/email_verified_at.
      The 2026-09-29 row (Geanluca, role fornecedor) has email NULL
      after migration — the merge-by-email rule cannot find it (see
      above). RLS status: not checked — backend bypasses RLS; direct
      client queries are not used.
- [x] `listings` — verified: id bigint, created_at timestamptz NOT
      NULL, title, location, category, price text, price_amount
      numeric, rating double, reviews bigint, image, description,
      owner_id uuid, latitude/longitude double. The 3 old listings
      have owner_id NULL and (after migration) company_id NULL.
- [x] `bookings` — verified: id bigint, user_id uuid NOT NULL,
      listing_id bigint NOT NULL, status text NOT NULL, created_at
      timestamptz NOT NULL, event_date date, paid boolean NOT NULL,
      stripe_session_id. 0 rows. start_time/guests added by migration.
- [x] `messages` — verified: id bigint, booking_id bigint NOT NULL,
      sender_id uuid NOT NULL, content text NOT NULL, created_at
      timestamptz NOT NULL. 0 rows. conversation_id added, booking_id
      relaxed to nullable by migration.
- [x] `reviews` — verified: id bigint, booking_id bigint NOT NULL,
      listing_id bigint NOT NULL, user_id uuid NOT NULL, rating
      integer NOT NULL, comment, created_at timestamptz NOT NULL.
      0 rows. author_name added, booking_id/user_id relaxed to
      nullable by migration.
- [x] `notifications`, `support_requests` — untouched by this backend.
      Confirm no other builder depends on changing them; leave them
      exactly as they are.
- [ ] Backup / snapshot exists before the first migration run
      (operator step at run time).
- [ ] Id defaults on listings/bookings/messages/reviews confirmed
      (check 1 above — the 2026-09-10 rows have sequential ids 1–3,
      which strongly suggests a sequence exists, but it was not
      directly verified).
