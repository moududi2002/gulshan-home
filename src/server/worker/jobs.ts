import type { Database } from "../db/client";
import { pruneExpiredGuestCarts } from "../modules/cart/cart.service";
import { expireUnpaidOrders } from "../modules/orders/transition.service";
import { expireSubstitutions } from "../modules/sourcing/substitution.service";
import { dispatchOutbox, releaseStuck } from "./outbox";

/** One pass of every background job. Each job is safe to run again or on several workers. */
export async function runTick(db: Database, now = new Date()) {
  const result: Record<string, unknown> = {};
  const jobs: [string, () => Promise<unknown>][] = [
    ["releasedStuck", () => releaseStuck(db, now)],
    ["expiredSubstitutions", () => expireSubstitutions(db, now)],
    ["expiredUnpaidOrders", () => expireUnpaidOrders(db, now)],
    ["outbox", () => dispatchOutbox(db, now)],
  ];
  for (const [name, job] of jobs) {
    try {
      result[name] = await job();
    } catch (err) {
      // One broken job must not stop the others.
      result[name] = { error: err instanceof Error ? err.message : String(err) };
    }
  }
  return result;
}

/** Slow housekeeping, run every few minutes. */
export async function runHousekeeping(db: Database, now = new Date()) {
  return { prunedGuestCarts: await pruneExpiredGuestCarts(db, now) };
}
