#!/bin/sh
# Render start for "event": run the Hono server from TypeScript source with Bun.
# Bun is preinstalled on Render's native runtimes (no install step needed).
# The server listens on $PORT (set by Render) and serves /api/* plus the
# built client from ../client/dist in production.
set -eu

if [ ! -f server/src/index.ts ]; then
  echo "ERROR: server/src/index.ts not found — the server code has not been built yet." >&2
  exit 1
fi
if [ ! -d client/dist ]; then
  echo "ERROR: client/dist not found — the client build did not run or failed." >&2
  exit 1
fi

exec bun run server/src/index.ts
