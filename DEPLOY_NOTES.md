# Deploy notes — "event" on Render (free) + Supabase (free)

Zero-cost launch: one Render Free Web Service (API + built client, same
origin) + the existing Supabase Free project (Postgres + Auth email). No
paid tier, no paid add-on, no card required on either side.

## Architecture (what this config assumes)

- `server/src/index.ts` — Bun + Hono server. Listens on `$PORT` (default
  3000), serves `/api/*`, implements `GET /api/health` (Render's health
  check), and serves static files from `../client/dist` in production.
- `client/` — Vite + React. `npm run build` produces `client/dist/`.
- Runtime on Render: the `node` native runtime, which ships **Bun
  preinstalled** — the service starts with `bun run server/src/index.ts`
  (no Bun install script, no Docker). Bun version pinned via `BUN_VERSION`
  in `render.yaml`.
- Secrets live only in the Render dashboard, never in files. The client
  build derives `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY` from
  `SUPABASE_URL` / `SUPABASE_ANON_KEY` (see `scripts/render-build.sh`).

## Step-by-step: first deploy

### 0. Prerequisites (human)

- [ ] This repo pushed to GitHub, GitLab or Bitbucket (Render deploys from
      git; Blueprints need a connected repo).
- [ ] `client/` and `server/` built by the parallel frontend/backend work:
      `server/src/index.ts` exists, `GET /api/health` returns 200,
      `npm run build` in `client/` produces `client/dist/`.

### 1. Supabase — resume the project and collect the 4 secrets

- [ ] Dashboard: resume the existing project in org `event-app`
      ("ddogean@gmail.com's Project", region us-west-2 / Oregon). Free-tier
      projects pause after 1 week of inactivity — resume from the dashboard
      (takes ~1–2 min, no cost).
- [ ] Project Settings > Database > Connection string: copy the **Session
      pooler** URI → this is `DATABASE_URL`.
- [ ] Project Settings > API: copy Project URL → `SUPABASE_URL`, `anon
      public` key → `SUPABASE_ANON_KEY`, `service_role` secret key →
      `SUPABASE_SERVICE_ROLE_KEY`. (The `service_role` key is server-only.)
- [ ] Run the database migrations against this project:
      `bun run --cwd server db:migrate` (drizzle-kit migrate — script
      already in `server/package.json`). This creates the event tables
      alongside the tables already in the project.
- [ ] NOTE: the project already contains 7 tables from an earlier,
      pre-prototype attempt (bookings, listings, messages, notifications,
      profiles, reviews, support_requests), including 3 listings and 1
      supplier profile. Do NOT wipe the database — migrations only add.
      Geanluca still has to confirm whether those 3 listings + 1 profile
      are his and should be kept.
- [ ] Optional: seed demo data with `--demo` (exact seed command/flag is
      still TBD with the backend builder — `server/src/seed.ts` exists but
      its CLI entry was not confirmed; do NOT seed demo data if the launch
      starts from zero with only real companies).

### 2. Render — create the service from the Blueprint

- [ ] Dashboard: **New > Blueprint**, connect the repo, select the branch.
- [ ] Render reads `render.yaml` and asks for the 4 values marked
      `sync: false`: `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`,
      `SUPABASE_SERVICE_ROLE_KEY`. Paste the values from step 1.
- [ ] Apply. Render creates the service, runs the build
      (`sh scripts/render-build.sh`: npm install + Vite build, then
      `bun install` for the server), and starts it
      (`sh scripts/render-start.sh`).
- [ ] If the name `event` is already taken, Render will say so — pick
      another name in `render.yaml` (the URL becomes
      `https://<name>.onrender.com`).
- [ ] IMPORTANT: set the env vars **before** the first deploy (or trigger a
      manual redeploy right after setting them). `VITE_SUPABASE_*` are baked
      into the client bundle at build time, so a build that ran without them
      produces a client that cannot talk to Supabase. The build script fails
      fast with a clear error if they are missing — that is intentional.

### 3. Verify

- [ ] `https://<name>.onrender.com/api/health` returns 200.
- [ ] Open `https://<name>.onrender.com` — the app loads; register a test
      account and confirm the Supabase Auth confirmation email arrives
      (6-digit OTP flow) instead of any demo code.
- [ ] Create a test company + listing, add to cart, check the 10% fee math
      (Pix/card only, no boleto).

### 4. Later (not for launch day)

- **Asaas (payments):** connect when real charging starts — API key via the
  secure vault, never in chat or in a file. Until then checkout stays
  simulated.
- **Custom domain:** optional, later. A paid domain is the only future cost
  in the plan; the free `onrender.com` subdomain is fine for launch.

## Known free-tier limits (not bugs)

- **Render Free:** the service **sleeps after ~15 min without traffic**;
  the first request after sleep takes ~30–60 s (cold start) while it wakes.
  750 free instance-hours/month — one service running 24/7 fits (~720 h),
  but a second free service would exceed it. No persistent disk (not
  needed — all data is in Supabase).
- **Supabase Free:** project **pauses after 1 week of inactivity** (resume
  in the dashboard, data is kept); 500 MB database; 50k monthly active
  users. If the app goes quiet for a week, the first visit after that will
  fail until the project is resumed — worth a weekly ping or a reminder.
- **Deploys:** every push to the connected branch auto-deploys (Render
  default). Roll back from the dashboard (Deploys > ⋯ > Roll back) if a
  deploy breaks.

## Local dev (for reference)

```sh
cp .env.example .env   # fill in the real values (Supabase dashboard)
npm run install:all    # install client + server deps
npm run dev            # API on :3000 + Vite dev server on :5173, together
npm run build          # build the client only (server runs from source)
npm start              # start the server (Bun, from server/src/index.ts)
```

## Open items / dependencies on the parallel work

- `server/src/index.ts`, `server/src/migrate.ts` and `client/package.json`
  do not exist yet (parallel builders still working). `server/package.json`
  already landed and matches this config (`start: bun run src/index.ts`,
  `db:migrate: drizzle-kit migrate`); `client/src/lib/supabase.ts` reads
  `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`, which the build script
  derives from the dashboard secrets. No lockfiles are committed yet
  (`server/bun.lockb`, `client/package-lock.json`) — the build script falls
  back to plain install in that case; committing lockfiles is recommended
  for reproducible builds. This config was written against the fixed
  contract; re-validate the build once the entry points land (`npm run
  build` must produce `client/dist/`, the server must serve it and answer
  `GET /api/health`).
- Exact `--demo` seed command/flag is TBD with the backend builder
  (`server/src/seed.ts` exists; its CLI entry was not confirmed).
- The Supabase project already holds 7 tables + 3 listings + 1 profile
  from an earlier attempt — migrations must add, never wipe; Geanluca to
  confirm whether to keep that data.
- If the backend builder ever switches the server to Node-only code, the
  start command can become `node …` — but as specified (Bun + Hono, run
  from source) Bun on Render is the correct choice; do not change it
  without a reason.
