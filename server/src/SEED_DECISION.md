# Seed decision — demo catalog for the "event" marketplace

## The decision

**Option A (recommended for launch): start production with ZERO demo data.**

- Do not run `src/seed.ts` at all.
- Real companies register in the app and build their own portfolio (listings, photos, prices, availability) inside the app.
- The marketplace launches empty and fills with real supply. Every listing is a real business that can actually be booked.

**Option B: launch with the demo catalog for demonstration, then delete it.**

- Run once: `bun run src/seed.ts --demo` (from `server/`).
- This inserts the prototype's demo catalog: 17 companies, 21 listings, 19 reviews — all in Campinas / Valinhos / São Paulo (SP), **not Curitiba** (the launch region). The demo catalog is the wrong city's supply for the Curitiba-first launch, and demo listings cannot be booked for real (no real business behind them).
- When real companies are onboarded, remove the demo rows: `bun run src/seed.ts --demo --remove` deletes only the demo rows. (`--reset` deletes them and re-inserts them; use it only to refresh the demo set.)

## The seed NEVER runs automatically

- `src/seed.ts` has no import-time side effects and is not called by `index.ts`.
- The standalone script refuses to run without the explicit `--demo` flag and prints a DEMO warning on every run.
- **Resolved — server action removed:** the `seedCatalog` action was removed from the production API dispatch (2026-12-08), and the client no longer calls it on mount. The seed can now only ever run from this script, by an operator, with `--demo`. `POST /api/actions {"action":"seedCatalog"}` returns `400 {"error":"Ação desconhecida: seedCatalog"}`.

## Coexistence with the pre-existing data in the live project

The live Supabase project ("ddogean@gmail.com's Project", org "event-app") already contains data from an earlier attempt: 7 tables, including a `listings` table with 3 rows ("Terraço Skyline ao Pôr do Sol", "Buffet Gastronômico Premium", "DJ + Som & Iluminação") and a `profiles` table with 1 supplier row (created 2026-09-29). That data stays untouched pending the owner's decision on whether those 3 listings and 1 profile are his and should be kept.

The seed is built to coexist with it:

- It inserts demo rows with the prototype's explicit ids (companies 1–17, listings 1–21, reviews 1–19) using `ON CONFLICT (id) DO NOTHING`, so re-running never duplicates rows.
- **Before inserting, it aborts if any demo id already exists with a different name/title.** The live listings table may have different columns than the prototype schema (its exact columns were not inspected in this task), and its 3 rows may hold low ids — so **the seed must be validated against the reconciled schema before its first run** against the live project. If the abort fires, run the seed against a fresh schema, or ask the coordinator to reconcile the ids first. Never force it.
- `--reset` / `--remove` delete **only** rows the seed itself created (matched by the seed's own id AND demo name/title/author/comment). They never run a blanket `DELETE FROM` on any table, and never touch the 3 pre-existing listings or the 1 profile.
- The seed inserts nothing else: no availability blocks, no favorites, no bookings, no cart items, no orders, no conversations/messages, no users/sessions, no subscriptions. All demo companies have plan `"none"`.

## What the seed contains (exact copy of the prototype's `seedCatalog`)

- 17 companies, 21 listings, 19 reviews — names, descriptions, prices in integer cents, categories, cities/neighbourhoods, photos, ratings, cancellation rules and verified flags reproduced exactly from the prototype (see `src/seed.ts` header for the source and the enrichment rules).
- Verified badge: the 8 demo companies with `reviewsCount >= 150` (Espaço Girassol, Chácara Recanto Verde, Sabor & Festa Buffet, Diversão Kids, Doce Encanto Decorações, Açúcar & Arte Confeitaria, ClickFest Foto e Filme, Studio Glam Beleza).
- All demo data is Campinas / Valinhos / São Paulo (SP). There is no Curitiba demo data.
- Image keys (`"salao"`, `"chacara"`, …) are keys into the prototype client's `IMAGES` map, not URLs — the production app must resolve them to real hosted images.

## Assumptions and ambiguities (not guessed — recorded)

1. **Ids are integer serials**, as in the prototype and in `src/schema.ts`. The seed inserts explicit ids 1–17 / 1–21 / 1–19 and resets each sequence to `MAX(id)`. If the schema ever switches to text/UUID ids, the seed needs rework.
2. **`verified` / `featured` are integers 0/1**, as in the prototype and in `src/schema.ts` (not booleans). If the schema changes them to boolean, change the `YES`/`NO` constants in `src/seed.ts`.
3. **Timestamps are bigint milliseconds** (`src/schema.ts`), so the seed passes numbers (`Date.now()`), not `Date` objects.
4. **Review `createdAt` is relative to the seed run** (seed time minus N days), exactly as in the prototype — not a fixed historical date. Re-running the seed later produces newer review dates.
5. **The prototype's enrichment phase is collapsed into the insert values.** The end state for the demo catalog is identical, but unlike the prototype the seed does not apply enrichment to pre-existing rows (deliberate: it must not mutate the live project's existing data).
6. **"Centro" is two different neighbourhoods**: Valinhos (-22.96923, -46.99736) for Mesa Posta Locações and for the "Chácara com piscina e deck amplo" listing override, and Campinas (-22.90633, -47.05979) for Prime Cerimonial. The seed keeps them distinct.
7. **The prototype's "occasions fill" step is a no-op** for the demo data (the phase-1 listings already carry occasions), so it is not reproduced as a separate step; occasions are in the insert values.
8. **The live `listings` table's exact columns were not inspected in this task.** The seed is written against the reconciled `src/schema.ts`; validate it against the live table (migration/drizzle-kit) before the first run against the live project.
