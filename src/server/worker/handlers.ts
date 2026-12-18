import { eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { notifications, orders, outboxEvents } from "../db/schema";

/**
 * What happens for each event type. Today: in-app notifications for the customer.
 * SMS and email are added here once a provider is chosen (Phase 6); nothing is pretended
 * to be sent before then. Event types without a handler are simply marked done.
 */

type OutboxEvent = typeof outboxEvents.$inferSelect;
export type Handler = (db: Database, ev: OutboxEvent, now: Date) => Promise<void>;

/** Status changes the customer hears about (the others are internal steps). */
const CUSTOMER_STATUSES = new Set([
  "placed",
  "confirmed",
  "awaiting_customer_approval",
  "packed",
  "out_for_delivery",
  "delivered",
  "delivery_failed",
  "cancelled",
  "refunded",
]);

async function orderOwner(db: Database, orderId: unknown) {
  if (typeof orderId !== "string") return null;
  const [o] = await db
    .select({ userId: orders.userId, orderNo: orders.orderNo })
    .from(orders)
    .where(eq(orders.id, orderId));
  return o ?? null;
}

/** One in-app message per event (dedupe key = event id), so a retried event never doubles it. */
function inApp(
  templateKey: string,
  pick: (p: Record<string, unknown>) => Record<string, unknown> | null,
): Handler {
  return async (db, ev, now) => {
    const data = pick(ev.payload);
    if (!data) return;
    const owner = await orderOwner(db, ev.payload.orderId);
    if (!owner) return;
    await db
      .insert(notifications)
      .values({
        userId: owner.userId,
        channel: "in_app",
        templateKey,
        payload: { orderId: ev.payload.orderId, orderNo: owner.orderNo, ...data },
        status: "sent",
        sentAt: now,
        dedupeKey: `in_app:${ev.id}`,
      })
      .onConflictDoNothing({ target: notifications.dedupeKey });
  };
}

export const HANDLERS: Record<string, Handler> = {
  "order.placed": inApp("order_placed", () => ({})),
  "order.status_changed": inApp("order_status", (p) =>
    CUSTOMER_STATUSES.has(String(p.to)) && p.actor !== "customer" ? { status: p.to } : null,
  ),
  "order.total_changed": inApp("order_total_changed", (p) => ({
    fromPaisa: p.fromPaisa,
    toPaisa: p.toPaisa,
  })),
  "order.approval_requested": inApp("order_approval_requested", (p) => ({
    substitutionId: p.substitutionId,
    priceDiffPaisa: p.priceDiffPaisa,
    expiresAt: p.expiresAt,
  })),
  "refund.succeeded": inApp("refund_succeeded", (p) => ({ amountPaisa: p.amountPaisa })),
};
