import { and, eq, lt, sql } from "drizzle-orm";
import { connection } from "next/server";
import { getDb } from "@/server/db/client";
import { outboxEvents } from "@/server/db/schema";

/**
 * GET /api/health: for uptime monitors. 200 when the database answers and the worker keeps up
 * (no event waiting more than 5 minutes); 503 otherwise. Says nothing about data or settings.
 */
export async function GET() {
  await connection(); // always live, never prerendered
  const started = Date.now();
  try {
    const db = getDb();
    await db.execute(sql`select 1`);
    const stuck = await db.$count(
      outboxEvents,
      and(
        eq(outboxEvents.status, "pending"),
        lt(outboxEvents.availableAt, new Date(Date.now() - 5 * 60_000)),
      ),
    );
    const ok = stuck === 0;
    return Response.json(
      { ok, database: "up", worker: ok ? "keeping up" : "behind", ms: Date.now() - started },
      { status: ok ? 200 : 503, headers: { "cache-control": "no-store" } },
    );
  } catch {
    return Response.json(
      { ok: false, database: "down" },
      { status: 503, headers: { "cache-control": "no-store" } },
    );
  }
}
