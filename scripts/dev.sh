#!/bin/sh
# Local dev: run the Bun API server and the Vite dev server together.
# - API:    http://localhost:3000 (or $PORT)
# - Client: http://localhost:5173 (Vite default; it proxies /api to the API —
#           see client/vite.config.ts)
# Needs a .env with DATABASE_URL / SUPABASE_* (copy .env.example to .env).
# Ctrl-C stops both.
set -eu

bun run server/src/index.ts &
SERVER_PID="$!"

cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

npm --prefix client run dev &
CLIENT_PID="$!"
wait "$CLIENT_PID"
