import { eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { notifications, orders, outboxEvents, users } from "../db/schema";
import { queueSms } from "../notify/sms";

/**
 * What happens for each event type: in-app notifications for the customer, and a queued SMS
 * for the moments that matter (ADR 0019). The SMS queue sends them; with no gateway set they
 * are recorded as not sent. Event types without a handler are simply marked done.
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
    .select({
      userId: orders.userId,
      orderNo: orders.orderNo,
      phone: users.phone,
      grandTotalPaisa: orders.grandTotalPaisa,
    })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(eq(orders.id, orderId));
  return o ?? null;
}

/** One SMS per event (dedupe key = event id). `pick` returns null to send nothing. */
function sms(
  pick: (p: Record<string, unknown>) => { templateKey: string; data?: Record<string, unknown> } | null,
): Handler {
  return async (db, ev) => {
    const choice = pick(ev.payload);
    if (!choice) return;
    const owner = await orderOwner(db, ev.payload.orderId);
    if (!owner) return;
    await queueSms(db, {
      userId: owner.userId,
      recipient: owner.phone,
      templateKey: choice.templateKey,
      payload: {
        orderId: ev.payload.orderId,
        orderNo: owner.orderNo,
        totalPaisa: owner.grandTotalPaisa,
        ...choice.data,
      },
      dedupeKey: `sms:${ev.id}`,
    });
  };
}

const all =
  (...hs: Handler[]): Handler =>
  async (db, ev, now) => {
    for (const h of hs) await h(db, ev, now);
  };

/** Status changes worth an SMS, by the status reached. */
const SMS_ON_STATUS: Record<string, string> = {
  awaiting_customer_approval: "approval_needed",
  out_for_delivery: "out_for_delivery",
  delivery_failed: "delivery_failed",
  cancelled: "order_cancelled",
};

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
  "order.placed": all(
    inApp("order_placed", () => ({})),
    // An online-payment order is "placed" for the customer only once the payment is verified.
    sms((p) => (p.status === "placed" ? { templateKey: "order_placed" } : null)),
  ),
  "order.status_changed": all(
    inApp("order_status", (p) =>
      CUSTOMER_STATUSES.has(String(p.to)) && p.actor !== "customer" ? { status: p.to } : null,
    ),
    sms((p) => {
      if (p.actor === "customer") return null;
      // pending_payment → placed is announced by payment.succeeded ("payment received").
      const key = SMS_ON_STATUS[String(p.to)];
      return key ? { templateKey: key } : null;
    }),
  ),
  "payment.succeeded": sms((p) =>
    p.orderPlaced ? { templateKey: "payment_received", data: { amountPaisa: p.amountPaisa } } : null,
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
  "refund.succeeded": all(
    inApp("refund_succeeded", (p) => ({ amountPaisa: p.amountPaisa })),
    sms((p) => ({ templateKey: "refund_succeeded", data: { amountPaisa: p.amountPaisa } })),
  ),
};
