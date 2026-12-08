import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

/**
 * Applies the SQL migrations in ../drizzle/ against DATABASE_URL.
 * Run: `bun run db:migrate:local` (or `bunx drizzle-kit migrate`).
 * Migrations are ADDITIVE-ONLY: no DROP, no DELETE of pre-existing data.
 */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error("DATABASE_URL não configurado.");
    process.exit(1);
  }
  const pool = new Pool({
    connectionString: url,
    ssl: url.includes("supabase.co")
      ? { rejectUnauthorized: false }
      : undefined,
  });
  const db = drizzle(pool);
  await migrate(db, { migrationsFolder: "../drizzle" });
  console.log("Migrations aplicadas com sucesso.");
  await pool.end();
}

main().catch((err) => {
  console.error("Falha ao aplicar migrations:", err);
  process.exit(1);
});
