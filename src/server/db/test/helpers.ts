import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "../schema";
import type { Database } from "../client";

/** Opens a pool to the test database prepared by global-setup.ts. */
export function openTestDb(): { db: Database; pool: Pool } {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("TEST_DATABASE_URL is required");
  const pool = new Pool({ connectionString: url, max: 4 });
  return { db: drizzle(pool, { schema }), pool };
}

/** Postgres error code (e.g. 23514 check_violation) from a driver error, if any. */
export function pgCode(err: unknown): string | undefined {
  let e: unknown = err;
  // Drizzle wraps driver errors; walk the cause chain.
  for (let i = 0; i < 5 && e; i++) {
    if (typeof e === "object" && e !== null && "code" in e && typeof e.code === "string") return e.code;
    e = typeof e === "object" && e !== null && "cause" in e ? e.cause : undefined;
  }
  return undefined;
}

export async function expectPgError(promise: Promise<unknown>, code: string) {
  try {
    await promise;
  } catch (err) {
    const actual = pgCode(err);
    if (actual !== code) throw new Error(`Expected Postgres error ${code}, got ${actual ?? String(err)}`);
    return;
  }
  throw new Error(`Expected Postgres error ${code}, but the query succeeded`);
}

let phoneCounter = 0;
/** A unique valid Bangladeshi mobile number for each call. */
export function testPhone(): string {
  phoneCounter += 1;
  return `+88017${String(Date.now() % 1_000_000)
    .padStart(6, "0")
    .slice(0, 4)}${String(phoneCounter).padStart(4, "0")}`;
}
