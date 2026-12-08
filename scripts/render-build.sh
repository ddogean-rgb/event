#!/bin/sh
# Render build for "event": install deps, build the Vite client, install server deps.
# Runs on Render's Node native runtime, which ships Bun preinstalled (build
# and run time) — no Bun install step needed. Bun version is pinned with
# BUN_VERSION in render.yaml.
# Expects to run from the repository root (Render's default working directory).
set -eu

# --- Client build-time env (baked into the bundle by Vite) -------------------
# VITE_API_URL defaults to '/api' (same origin — the server serves the client).
# VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are derived from the server-side
# Supabase vars so only the 4 secrets need setting in the Render dashboard.
# An explicitly set VITE_* value always wins over the derived one.
export VITE_API_URL="${VITE_API_URL:-/api}"
export VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-${SUPABASE_URL:-}}"
export VITE_SUPABASE_ANON_KEY="${VITE_SUPABASE_ANON_KEY:-${SUPABASE_ANON_KEY:-}}"

# Fail fast with a clear message instead of baking empty Supabase values
# into the client bundle (which would deploy a broken app that still "builds").
if [ -z "$VITE_SUPABASE_URL" ] || [ -z "$VITE_SUPABASE_ANON_KEY" ]; then
  echo "ERROR: SUPABASE_URL and SUPABASE_ANON_KEY must be set in the Render" >&2
  echo "dashboard (service > Environment) before the first deploy — the" >&2
  echo "client build bakes them in as VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY." >&2
  echo "See DEPLOY_NOTES.md." >&2
  exit 1
fi

# --- Client (Vite + React, npm): install deps and build into client/dist/ ---
# NOTE: render.yaml sets NODE_ENV=production, and npm omits devDependencies
# under it — but the client build needs vite/typescript (devDeps). Force them
# in with --include=dev so the build works on Render exactly as locally.
if [ -f client/package-lock.json ]; then
  npm --prefix client ci --include=dev
else
  npm --prefix client install --include=dev
fi
npm --prefix client run build

# --- Server (Bun + Hono): install deps ---------------------------------------
# The server runs from TypeScript source with Bun, so there is no server
# build step. Frozen lockfile when one is committed, plain install otherwise.
if [ -f server/bun.lockb ] || [ -f server/bun.lock ]; then
  bun install --cwd server --frozen-lockfile
else
  bun install --cwd server
fi

echo "Build OK: client/dist built, server deps installed."
