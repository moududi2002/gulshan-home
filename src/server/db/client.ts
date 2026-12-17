import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { serverEnv } from "../env";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema>;
/** A transaction handle; services accept `DbOrTx` so they can join a caller's transaction. */
export type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DbOrTx = Database | Transaction;

type Global = typeof globalThis & { __ghPool?: Pool; __ghDb?: Database };
const g = globalThis as Global;

/** Shared connection pool. Reused across hot reloads in development. */
export function getDb(): Database {
  if (g.__ghDb) return g.__ghDb;
  const env = serverEnv();
  const pool = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "gulshan-home",
  });
  // Every session works in UTC; Asia/Dhaka conversion happens only for display.
  pool.on("connect", (client) => {
    void client.query("SET TIME ZONE 'UTC'");
  });
  g.__ghPool = pool;
  g.__ghDb = drizzle(pool, { schema });
  return g.__ghDb;
}

/** Close the pool (scripts and tests). */
export async function closeDb(): Promise<void> {
  await g.__ghPool?.end();
  g.__ghPool = undefined;
  g.__ghDb = undefined;
}
