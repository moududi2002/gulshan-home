import { and, desc, eq, inArray, lt } from "drizzle-orm";
import { authorize, type Principal } from "../../auth/authorize";
import type { Database } from "../../db/client";
import { deliveryAssignments, deliveryTracking, orders, users } from "../../db/schema";
import { AppError } from "../../http/errors";
import { distanceM } from "../../../lib/geo";
import { getSetting } from "../settings/settings.service";

/**
 * Live delivery tracking (ADR 0021). The rider's phone sends its position while the bags are
 * with the rider; the customer sees it only while the order is on the way to them; positions
 * are deleted a few days after the delivery ends.
 *
 * Privacy: the customer never sees where the rider is before "out for delivery", never after it
 * ends, and never the rider's history, only the latest point. Times are the server's, not the
 * phone's, so a wrong clock cannot fake freshness.
 */

/** Statuses in which the rider's phone sends its position. */
const SHARING = ["picked_up", "out_for_delivery"] as const;
/** A point older than this is shown as "last seen", not live. */
export const STALE_AFTER_SECONDS = 120;
/** Phones report poor fixes indoors; anything vaguer than this is not useful on a city street. */
const MAX_ACCURACY_M = 1_000;

export async function recordRiderLocation(
  db: Database,
  principal: Principal,
  assignmentId: string,
  input: { lat: number; lng: number; accuracyM?: number | null },
  now = new Date(),
): Promise<{ stored: boolean; nextInSeconds: number }> {
  const [a] = await db.select().from(deliveryAssignments).where(eq(deliveryAssignments.id, assignmentId));
  if (!a) throw new AppError("not_found", "Not found.");
  authorize(principal, "delivery:update", { assignedRiderIds: [a.riderId] });
  if (!(SHARING as readonly string[]).includes(a.status))
    throw new AppError("conflict", "Location is shared only while you carry the bags.", undefined, {
      reason: "not_sharing",
    });
  const { trackingIntervalSeconds } = await getSetting(db, "delivery_modes");
  if (input.accuracyM != null && input.accuracyM > MAX_ACCURACY_M)
    return { stored: false, nextInSeconds: trackingIntervalSeconds };

  // One point per interval at most: a chatty or replayed phone cannot flood the table.
  const [last] = await db
    .select({ at: deliveryTracking.recordedAt })
    .from(deliveryTracking)
    .where(eq(deliveryTracking.assignmentId, a.id))
    .orderBy(desc(deliveryTracking.recordedAt))
    .limit(1);
  const minGapMs = Math.max(trackingIntervalSeconds - 2, 3) * 1000;
  if (last && now.getTime() - last.at.getTime() < minGapMs)
    return { stored: false, nextInSeconds: trackingIntervalSeconds };

  await db.insert(deliveryTracking).values({
    assignmentId: a.id,
    lat: input.lat,
    lng: input.lng,
    accuracyM: input.accuracyM == null ? null : Math.round(input.accuracyM),
    recordedAt: now,
  });
  return { stored: true, nextInSeconds: trackingIntervalSeconds };
}

export type TrackingPoint = {
  live: boolean;
  lat: number;
  lng: number;
  accuracyM: number | null;
  ageSeconds: number;
  /** Straight-line distance to the delivery address, when the address has a pin. */
  distanceM: number | null;
  destination: { lat: number; lng: number } | null;
};
export type TrackingView = { live: false; reason: "not_on_the_way" | "no_position_yet" } | TrackingPoint;

async function latestPoint(db: Database, orderId: string) {
  const [p] = await db
    .select({
      lat: deliveryTracking.lat,
      lng: deliveryTracking.lng,
      accuracyM: deliveryTracking.accuracyM,
      recordedAt: deliveryTracking.recordedAt,
    })
    .from(deliveryTracking)
    .innerJoin(deliveryAssignments, eq(deliveryAssignments.id, deliveryTracking.assignmentId))
    .where(and(eq(deliveryAssignments.orderId, orderId), inArray(deliveryAssignments.status, [...SHARING])))
    .orderBy(desc(deliveryTracking.recordedAt))
    .limit(1);
  return p ?? null;
}

function view(
  p: NonNullable<Awaited<ReturnType<typeof latestPoint>>>,
  dest: { lat?: number | null; lng?: number | null },
  now: Date,
): TrackingPoint {
  const ageSeconds = Math.max(0, Math.round((now.getTime() - p.recordedAt.getTime()) / 1000));
  const destination = dest.lat != null && dest.lng != null ? { lat: dest.lat, lng: dest.lng } : null;
  return {
    live: ageSeconds <= STALE_AFTER_SECONDS,
    lat: p.lat,
    lng: p.lng,
    accuracyM: p.accuracyM,
    ageSeconds,
    distanceM: destination ? distanceM(p, destination) : null,
    destination,
  };
}

/** The customer's view of their own order: only while it is out for delivery. */
export async function getCustomerTracking(
  db: Database,
  userId: string,
  orderId: string,
  now = new Date(),
): Promise<TrackingView> {
  const [o] = await db
    .select({ status: orders.status, address: orders.addressSnapshot })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  if (!o) throw new AppError("not_found", "Order not found.");
  if (o.status !== "out_for_delivery") return { live: false, reason: "not_on_the_way" };
  const p = await latestPoint(db, orderId);
  if (!p) return { live: false, reason: "no_position_yet" };
  return view(p, o.address, now);
}

/** Ops: where the rider of this order was last seen (scope checked by the caller's order read). */
export async function getOpsTracking(db: Database, orderId: string, now = new Date()) {
  const [o] = await db
    .select({ address: orders.addressSnapshot, riderName: users.name })
    .from(orders)
    .leftJoin(
      deliveryAssignments,
      and(eq(deliveryAssignments.orderId, orders.id), inArray(deliveryAssignments.status, [...SHARING])),
    )
    .leftJoin(users, eq(users.id, deliveryAssignments.riderId))
    .where(eq(orders.id, orderId));
  if (!o) return null;
  const p = await latestPoint(db, orderId);
  return p ? { riderName: o.riderName, ...view(p, o.address, now) } : null;
}

/** Housekeeping: deletes positions of deliveries that ended more than the retention period ago. */
export async function pruneTracking(db: Database, now = new Date()): Promise<number> {
  const { trackingRetentionDays } = await getSetting(db, "delivery_modes");
  const cutoff = new Date(now.getTime() - trackingRetentionDays * 86_400_000);
  const rows = await db
    .delete(deliveryTracking)
    .where(
      inArray(
        deliveryTracking.assignmentId,
        db
          .select({ id: deliveryAssignments.id })
          .from(deliveryAssignments)
          .where(
            and(
              inArray(deliveryAssignments.status, ["delivered", "failed", "cancelled"]),
              lt(deliveryAssignments.updatedAt, cutoff),
            ),
          ),
      ),
    )
    .returning({ id: deliveryTracking.id });
  return rows.length;
}
