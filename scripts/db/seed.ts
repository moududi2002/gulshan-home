/**
 * Inserts reference data (roles, launch zones, categories, business settings).
 * Usage: pnpm db:seed   Idempotent: existing rows are left unchanged.
 */
import { existsSync } from "node:fs";
import { closeDb, getDb } from "../../src/server/db/client";
import { seedReferenceData } from "../../src/server/db/seed/seed";

async function main() {
  if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
  try {
    const inserted = await seedReferenceData(getDb());
    console.log("Seed done. New rows:", inserted);
  } finally {
    await closeDb();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
