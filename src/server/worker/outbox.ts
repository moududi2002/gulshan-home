import { and, eq, inArray, lt, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { outboxEvents } from "../db/schema";
import { HANDLERS } from "./handlers";

/**
 * Transactional outbox dispatcher (ADR 0014). Events are written in the same transaction as
 * the business change; this loop delivers them at least once. Handlers must be idempotent
 * (notifications use a dedupe key per event).
 *
 * - Claims a batch with FOR UPDATE SKIP LOCKED, so several workers never take the same event.
 * - Failures retry with exponential backoff; after MAX_ATTEMPTS the event is parked as failed.
 * - Events stuck in "processing" (worker crashed) are released after STUCK_MINUTES.
 */

export const MAX_ATTEMPTS = 8;
const STUCK_MINUTES = 5;

type OutboxEvent = typeof outboxEvents.$inferSelect;

export async function claimBatch(db: Database, now: Date, limit = 50): Promise<OutboxEvent[]> {
  return db
    .update(outboxEvents)
    .set({ status: "processing", lockedAt: now, attempts: sql`${outboxEvents.attempts} + 1` })
    .where(
      inArray(
        outboxEvents.id,
        db
          .select({ id: outboxEvents.id })
          .from(outboxEvents)
          .where(and(eq(outboxEvents.status, "pending"), sql`${outboxEvents.availableAt} <= ${now}`))
          .orderBy(outboxEvents.availableAt, outboxEvents.id)
          .limit(limit)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
}

/** Seconds to wait before attempt n+1: 30s, 1m, 2m, 4m … capped at 1 hour. */
export const backoffSeconds = (attempts: number) => Math.min(30 * 2 ** (attempts - 1), 3_600);

export async function releaseStuck(db: Database, now: Date): Promise<number> {
  const rows = await db
    .update(outboxEvents)
    .set({ status: "pending", lockedAt: null })
    .where(
      and(
        eq(outboxEvents.status, "processing"),
        lt(outboxEvents.lockedAt, new Date(now.getTime() - STUCK_MINUTES * 60_000)),
      ),
    )
    .returning({ id: outboxEvents.id });
  return rows.length;
}

export async function dispatchOutbox(
  db: Database,
  now = new Date(),
  limit = 50,
): Promise<{ done: number; retried: number; failed: number }> {
  const out = { done: 0, retried: 0, failed: 0 };
  for (const ev of await claimBatch(db, now, limit)) {
    try {
      const handler = HANDLERS[ev.eventType];
      if (handler) await handler(db, ev, now);
      await db
        .update(outboxEvents)
        .set({ status: "done", processedAt: now, lockedAt: null, lastError: null })
        .where(eq(outboxEvents.id, ev.id));
      out.done++;
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 1_000);
      const dead = ev.attempts >= MAX_ATTEMPTS;
      await db
        .update(outboxEvents)
        .set({
          status: dead ? "failed" : "pending",
          lockedAt: null,
          lastError: message,
          availableAt: new Date(now.getTime() + backoffSeconds(ev.attempts) * 1_000),
        })
        .where(eq(outboxEvents.id, ev.id));
      if (dead) out.failed++;
      else out.retried++;
    }
  }
  return out;
}
