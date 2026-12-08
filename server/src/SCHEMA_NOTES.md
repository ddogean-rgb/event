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
pre-existing profile is a supplier created 2026-09-29 (has `cnpj`,
`stripe_account_id`, `stripe_onboarded` columns). **All of them were left
untouched** — no row was read, changed or deleted by this backend work, and
the migration never deletes data. **Geanluca still has to confirm whether
the 3 listings and the 1 profile are his and should be kept, adapted, or
removed.** Until he decides, the backend treats them as ordinary data:

- The 3 listings have no `company_id` pointing at an `event` company (the
  column is added by the migration as nullable if missing, and stays NULL
  for them). `getCatalog` skips listings whose company is unknown, so they
  do **not** appear in the marketplace until they are linked to a company
  (or the owner decides otherwise). They are still visible via direct
  `getAvailability` / `getListingReviews` calls by id.
- The 1 profile keeps its `cnpj` / `stripe_*` columns: the Drizzle schema
  does not declare them, so backend inserts/updates never write them.
  If the same person signs in with the profile's email, `registerUser` /
  `login` / `verifyEmail` **re-key that row to the Supabase Auth user id**
  (update of `profiles.id` only) instead of creating a duplicate — see
  `upsertProfileFromAuth` in `server/src/actions.ts`.

## Reused tables (mapping prototype → live table)

The backend could **not** inspect the live database (no credentials in this
task), so the column lists below are **assumptions** taken from the
prototype's schema. The migration only ever runs `CREATE TABLE IF NOT
EXISTS` and `ADD COLUMN IF NOT EXISTS` — it never renames, retypes or
drops a column. If the live table differs, fix the Drizzle schema
(`server/src/schema.ts`) and the actions **first** (see checklist).

| Live table | Prototype concept | Assumed columns used by the backend |
|---|---|---|
| `profiles` | `users` | `id` (text PK = Supabase Auth user id), `email`, `name`, `phone`, `account_type` (`cliente`/`empresa`), `email_verified_at` (bigint ms), `created_at` (bigint ms). **Not** declared (left as-is): `cnpj`, `stripe_account_id`, `stripe_onboarded`, any other pre-existing columns. Prototype columns **dropped**: `password_hash`, `salt`, `verification_code_hash`, `verification_code_expires_at`, `verification_attempts`, `verification_last_sent_at` — passwords and OTP email now live in Supabase Auth; OTP rate-limit state lives in `email_otp_attempts`. |
| `listings` | `listings` | `id` (integer), `company_id` (integer), `title`, `category`, `kind` (`aluguel`/`servico`/`venda`), `price_cents` (integer), `unit`, `city`, `neighborhood`, `lat_x1e6`, `lng_x1e6`, `image_key`, `gallery` (comma-separated), `cancellation_policy`, `description`, `occasions` (comma-separated), `featured` (0/1), `created_at` (bigint ms). |
| `bookings` | `bookings` | `id` (integer), `listing_id` (integer), `event_date` (text `YYYY-MM-DD`), `start_time` (text `HH:MM`), `guests` (integer), `status` (`confirmado`/`cancelado`), `created_at` (bigint ms). **Added by migration:** `user_id` (text, nullable — owner of the booking). |
| `messages` | `messages` | `id` (integer), `conversation_id` (integer), `sender` (`eu`/`empresa`), `text`, `created_at` (bigint ms). |
| `reviews` | `reviews` | `id` (integer), `listing_id` (integer), `author_name`, `rating` (integer 1–5), `comment`, `created_at` (bigint ms). |

## Added tables (did not exist in the project)

| Table | Purpose |
|---|---|
| `companies` | Marketplace companies. `owner_id` (text, nullable) = owning app user (`profiles.id`). `plan` / `plan_expires_at` drive the no-fee rule. |
| `subscriptions` | Plan purchases (`semestral` R$ 1.997 / `anual` R$ 2.997). `user_id` + `company_id`. |
| `orders` | Checkout orders (`subtotal_cents`, `fee_cents`, `total_cents`, `payment_method` pix/cartao). `user_id`. |
| `order_items` | Line items of an order (title/qty/unit price/event date snapshot). |
| `cart_items` | Per-user cart. `user_id` + `listing_id` + `event_date`. |
| `favorites` | Per-user favorites. `user_id` + `listing_id` (unique together). |
| `blocked_dates` | Dates a company blocks on a listing. Unique (`listing_id`, `date`). |
| `conversations` | Per-user chats with companies. `user_id` + `company_id` + `listing_id`. |
| `sessions` | Kept only for compatibility with the prototype's table list; **unused** at runtime (Supabase JWTs replace DB sessions). |
| `email_otp_attempts` | OTP rate-limit state: `email`, `attempts`, `last_sent_at`, `window_started_at` (all bigint ms). Drives the 5-attempts/hour cap on `verifyEmail` and the 60 s cooldown on `resendVerificationCode`. |

Ownership columns added to reused tables: only `bookings.user_id` (the
other reused tables have no per-user data in the prototype model).

## Migrations are additive-only

`drizzle/0001_init.sql` contains **no** `DROP TABLE`, `DROP COLUMN`,
`DELETE`, `TRUNCATE` or destructive `ALTER`. It uses only:

- `CREATE TABLE IF NOT EXISTS` (full definition, used only when the table
  does not exist yet),
- `ALTER TABLE … ADD COLUMN IF NOT EXISTS` (adds each backend column the
  reused tables may lack, as nullable — never `NOT NULL` on existing data),
- `CREATE [UNIQUE] INDEX IF NOT EXISTS`.

**No foreign-key constraints are emitted.** The live tables' id types are
unverified (e.g. `listings.id` might be `uuid` rather than `integer`), and
an FK against a mismatched type would fail the migration or block inserts.
Drizzle `references()` in `server/src/schema.ts` only documents intent and
drives `relations()`; the database does not enforce them until the
reconciliation below confirms the types. Application code enforces
ownership and existence checks instead (404 when a referenced company /
listing / conversation does not belong to the caller).

The partial unique index `bookings_confirmed_unique` on
`(listing_id, event_date) WHERE status = 'confirmado'` is the DB-level
backstop for the transactional availability check in `checkout` — it makes
a double-booking impossible even under concurrency.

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

## RECONCILIATION CHECKLIST — verify against the live project before running migrations

Run these in the Supabase SQL editor (or `psql`) and compare with the
assumptions above. **Do not run the migration until every item is
confirmed or the schema/actions have been adapted to what is actually
there.**

```sql
SELECT table_name FROM information_schema.tables
WHERE table_schema = 'public' ORDER BY 1;
-- expect: bookings, listings, messages, notifications, profiles,
-- reviews, support_requests (+ the new tables after migration)

SELECT table_name, column_name, data_type, is_nullable, column_default
FROM information_schema.columns WHERE table_schema = 'public'
AND table_name IN ('profiles','listings','bookings','messages','reviews')
ORDER BY table_name, ordinal_position;

SELECT conname, contype FROM pg_constraint
WHERE connamespace = 'public'::regnamespace;
-- note any PRIMARY KEY / FOREIGN KEY / UNIQUE constraints already present

SELECT policyname, tablename, cmd FROM pg_policies
WHERE schemaname = 'public';
-- note RLS policies (backend bypasses them; direct client queries don't)
```

### `profiles` — confirm:
- [ ] `id` column: type (`text`? `uuid`?) and is it the Supabase Auth user
      id? (The 2026-09-29 row: does its `id` match an id in Auth > Users?)
- [ ] Does an `email` column exist? Type? Nullable? Any duplicate emails?
- [ ] Does a `name` column exist, or is it called something else
      (`full_name`, `display_name`, `company_name`…)? Same for `phone`.
- [ ] Does `account_type` exist? Values used (`cliente`/`empresa`, or
      `customer`/`supplier`, or other)?
- [ ] `email_verified_at` / `created_at`: exist? Types (`bigint`,
      `timestamptz`, `timestamp`)? The backend writes bigint milliseconds.
- [ ] `cnpj`, `stripe_account_id`, `stripe_onboarded`: confirm they exist
      and must be preserved (backend never writes them).
- [ ] Is RLS enabled on `profiles`? Which policies?

### `listings` — confirm:
- [ ] `id` type: `integer`/`bigint`/`serial` (assumed) or `uuid`?
      **If uuid, the backend's integer ids, `company_id` joins and the
      seed (which inserts without ids) all need adapting — do not migrate
      blind.**
- [ ] `company_id`: exists? Type? Nullable? (The 3 old listings: what is
      their `company_id` — NULL or a value? What does it point to?)
- [ ] `title`, `category`, `kind`, `price_cents`, `unit`, `city`,
      `description`: exist with these exact names? Types? (`price_cents`
      integer cents, or a `price` numeric/decimal in reais?)
- [ ] `neighborhood`, `lat_x1e6`/`lng_x1e6` (or `lat`/`lng` float?),
      `image_key`, `gallery`, `cancellation_policy`, `occasions`,
      `featured`, `created_at`: exist? Names/types?
- [ ] The 3 old listings: full row dump — decide with Geanluca whether to
      keep them, link them to a company, or remove them.

### `bookings` — confirm:
- [ ] `id` type (`integer` assumed vs `uuid`?).
- [ ] `listing_id`, `event_date`, `start_time`, `guests`, `status`,
      `created_at`: exist? Names/types? (`event_date` text `YYYY-MM-DD`,
      or `date`/`timestamptz`? `status` values — `confirmado`/`cancelado`,
      or `confirmed`/`cancelled`, or other?)
- [ ] 0 rows expected — confirm the table is empty before the partial
      unique index is created.

### `messages` — confirm:
- [ ] `id` type; `conversation_id`: exists? (There is no `conversations`
      table in the old project — what did `conversation_id` point to?)
- [ ] `sender`, `text`, `created_at`: names/types? (`sender` values
      `eu`/`empresa`, or user ids, or other?)

### `reviews` — confirm:
- [ ] `id` type; `listing_id`, `author_name`, `rating`, `comment`,
      `created_at`: names/types? (`rating` integer 1–5?)

### `notifications`, `support_requests` — confirm:
- [ ] Untouched by this backend. Confirm no other builder depends on
      changing them; leave them exactly as they are.

### General — confirm:
- [ ] No other application is writing to these tables concurrently.
- [ ] A database backup / snapshot exists (Supabase dashboard → Database →
      Backups) before the first migration run.
- [ ] After migration, run `SELECT` spot-checks: the 3 listings and the 1
      profile are still there, byte-identical.
