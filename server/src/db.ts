import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

let pool: Pool | null = null;
let db: Db | null = null;

/** True when DATABASE_URL is set (does not test connectivity). */
export function isDbConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL);
}

/**
 * Lazily creates the pg Pool + Drizzle instance.
 * Throws a clear error (instead of crashing the process) when DATABASE_URL
 * is missing, so the server can still boot and answer /api/health.
 */
export function getDb(): Db {
  if (db) return db;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      "DATABASE_URL não configurado. Defina DATABASE_URL com a connection string do Postgres (Supabase) para usar o banco de dados.",
    );
  }
  pool = new Pool({
    connectionString: url,
    // Supabase Postgres requires SSL; its cert is not in the default trust
    // chain for self-hosted pools, so allow it (standard for Supabase).
    ssl: url.includes("supabase.co")
      ? { rejectUnauthorized: false }
      : undefined,
    max: 10,
  });
  pool.on("error", (err) => {
    console.error("[db] pool error:", err.message);
  });
  db = drizzle(pool, { schema });
  return db;
}

export async function closeDb(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
    db = null;
  }
}
