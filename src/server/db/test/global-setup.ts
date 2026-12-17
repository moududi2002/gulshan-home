import { existsSync } from "node:fs";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";

/** Fresh schema + all migrations before the database test run. */
export default async function setup() {
  if (!process.env.TEST_DATABASE_URL && existsSync(".env.test.local")) {
    process.loadEnvFile(".env.test.local");
  }
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required for pnpm test:db");
  if (!/test/i.test(new URL(url).pathname)) {
    throw new Error("Refusing to reset a database whose name does not contain 'test'");
  }
  // Tests import the app's db client, which reads DATABASE_URL.
  process.env.DATABASE_URL = url;

  const pool = new Pool({ connectionString: url, max: 1 });
  try {
    await pool.query(
      "DROP SCHEMA IF EXISTS public CASCADE; DROP SCHEMA IF EXISTS drizzle CASCADE; CREATE SCHEMA public;",
    );
    await migrate(drizzle(pool), { migrationsFolder: "./drizzle" });
  } finally {
    await pool.end();
  }
}
