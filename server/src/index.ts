import { Hono } from "hono";
import { cors } from "hono/cors";
import { z } from "zod";
import { ACTIONS, type Ctx } from "./actions";
import { getDb, isDbConfigured } from "./db";
import { getAuthUser } from "./lib/auth";
import { ApiError } from "./lib/errors";

/**
 * HTTP server: Bun + Hono.
 *
 * - GET  /api/health  -> { ok: true } (works even without a database)
 * - POST /api/actions -> { action, args } dispatch, returns the action's
 *   result as JSON, or { error } with 400/401/403/404/429/500.
 * - In production, serves the built client from ../../client/dist (static +
 *   SPA fallback); /api/* is never served as static.
 *
 * Auth: getAuthUser (lib/auth.ts) is called once per request from the
 * Authorization Bearer JWT; the result is passed into actions via ctx.
 * Actions may THROW A `Response` (401/403, Auth builder pattern) — the
 * dispatcher catches `err instanceof Response` and returns it directly.
 */

const app = new Hono();

const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN;
app.use(
  "/api/*",
  cors({
    // Permissive in dev (no CLIENT_ORIGIN set); locked to the client
    // origin in production when CLIENT_ORIGIN is configured.
    origin: CLIENT_ORIGIN ?? "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  }),
);

app.get("/api/health", (c) => {
  return c.json({
    ok: true,
    dbConfigured: isDbConfigured(),
    authConfigured: Boolean(
      process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY,
    ),
  });
});

app.post("/api/actions", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "Corpo JSON inválido." }, 400);
  }
  const parsed = z
    .object({ action: z.string(), args: z.unknown().optional() })
    .safeParse(body);
  if (!parsed.success) {
    return c.json({ error: "Use { action, args }." }, 400);
  }
  const { action, args } = parsed.data;
  const entry = ACTIONS[action];
  if (!entry) {
    return c.json({ error: `Ação desconhecida: ${action}` }, 400);
  }

  // Auth is resolved once per request; actions receive it via ctx.
  // If lib/auth.ts cannot validate (e.g. Supabase not configured), its
  // getServiceClient throws — treat as unauthenticated, not a 500, so
  // public actions still work and protected ones get a clean 401.
  let authUser: Ctx["authUser"] = null;
  try {
    authUser = await getAuthUser(c.req.raw);
  } catch (err) {
    console.error("[auth] getAuthUser falhou:", (err as Error).message);
    authUser = null;
  }

  try {
    const validatedArgs = entry.schema.parse(args ?? {});
    // getPlans / logout are pure (no DB); every other action needs it.
    // getDb() throws a clear error when DATABASE_URL is missing instead
    // of crashing the process — /api/health keeps answering.
    const needsDb = action !== "getPlans" && action !== "logout";
    const db = needsDb ? getDb() : (null as unknown as Ctx["db"]);
    const result = await entry.handler(validatedArgs, { db, authUser });
    return c.json(result);
  } catch (err) {
    // 1. Thrown Response (Auth builder pattern: requireAuth 401,
    //    requireVerifiedEmail 403) — return it as-is.
    if (err instanceof Response) return err;
    // 2. Zod validation -> 400.
    if (err instanceof z.ZodError) {
      const first = err.issues[0];
      return c.json(
        { error: first?.message ?? "Dados inválidos." },
        400,
      );
    }
    // 3. ApiError -> its status (incl. 429 with retryAfterSeconds).
    if (err instanceof ApiError) {
      return c.json(
        { error: err.message, ...(err.extra ?? {}) },
        err.status as 400 | 401 | 403 | 404 | 429 | 500,
      );
    }
    // 4. Anything else -> 500 (message only; never leak internals/tokens).
    // Expected config errors (DATABASE_URL missing) are returned without a
    // stack trace — the message itself is the diagnosis.
    const isConfigError =
      err instanceof Error && err.message.includes("DATABASE_URL");
    if (!isConfigError) console.error(`[actions:${action}]`, err);
    const message = isConfigError
      ? err.message
      : "Erro interno do servidor.";
    return c.json({ error: message }, 500);
  }
});

/* ---- Static client (production) ------------------------------------ */

const CLIENT_DIST = new URL("../../client/dist/", import.meta.url).pathname;

async function tryServeStatic(pathname: string): Promise<Response | null> {
  const distDir = Bun.file(CLIENT_DIST + "index.html");
  if (!(await distDir.exists())) return null; // no built client present
  const clean = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  if (clean.includes("..")) return new Response(distDir);
  const file = Bun.file(CLIENT_DIST + clean);
  if (await file.exists()) return new Response(file);
  // SPA fallback: unknown paths serve index.html (client-side routing).
  return new Response(distDir);
}

app.get("*", async (c) => {
  const pathname = new URL(c.req.url).pathname;
  if (pathname.startsWith("/api/")) {
    return c.json({ error: "Rota não encontrada." }, 404);
  }
  const res = await tryServeStatic(pathname);
  if (!res) return c.json({ error: "Cliente não construído." }, 404);
  return res;
});

const PORT = Number(process.env.PORT ?? 3000);
console.log(`[event-server] ouvindo na porta ${PORT}`);
console.log(
  `[event-server] db: ${isDbConfigured() ? "DATABASE_URL configurado" : "DATABASE_URL AUSENTE — ações de banco vão falhar com mensagem clara"}`,
);

export default {
  port: PORT,
  fetch: app.fetch,
};
