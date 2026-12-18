import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { notifications } from "../db/schema";

/**
 * Claims due `notifications` rows of one channel (SKIP LOCKED, so workers never share one)
 * and marks the attempt by bumping `attempts` and `updated_at`; the backoff (30s, 1m, 2m, 4m …)
 * then keeps other workers off the row until the next try.
 */
export async function claimDue(db: Database, channel: "sms" | "email", now: Date, limit: number) {
  return db
    .update(notifications)
    .set({ attempts: sql`${notifications.attempts} + 1`, updatedAt: now })
    .where(
      inArray(
        notifications.id,
        db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.channel, channel),
              eq(notifications.status, "queued"),
              sql`(${notifications.attempts} = 0 or ${notifications.updatedAt} <= ${now}::timestamptz
                   - make_interval(secs => 30 * power(2, greatest(${notifications.attempts} - 1, 0))))`,
            ),
          )
          .orderBy(notifications.createdAt)
          .limit(limit)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
}
