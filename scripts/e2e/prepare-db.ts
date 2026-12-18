/**
 * Prepares the end-to-end test database: drops and recreates its schema, applies every
 * migration, then loads the reference data and the demo catalogue and staff.
 * E2E_DATABASE_URL must name a throwaway database (its name must contain "e2e" or "test").
 * Usage: pnpm e2e:prepare
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { Pool } from "pg";

async function main() {
  if (!process.env.E2E_DATABASE_URL && existsSync(".env.e2e.local")) process.loadEnvFile(".env.e2e.local");
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error("E2E_DATABASE_URL is required");
  if (!/e2e|test/i.test(new URL(url).pathname)) {
    throw new Error("Refusing to reset a database whose name does not contain 'e2e' or 'test'");
  }
  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query(
      "DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;",
    );
  } finally {
    await pool.end();
  }
  const env = {
    ...process.env,
    DATABASE_URL: url,
    MIGRATION_DATABASE_URL: url,
    NODE_ENV: "development" as const,
    ALLOW_DEMO_SEED: "true",
  };
  // Saved staff sessions belong to the old database.
  if (existsSync("e2e/.output")) {
    for (const f of readdirSync("e2e/.output")) if (f.startsWith("state-")) rmSync(`e2e/.output/${f}`);
  }
  for (const script of ["db:migrate", "db:seed", "db:seed:demo"]) {
    execFileSync("pnpm", ["-s", script], { env, stdio: "inherit" });
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
