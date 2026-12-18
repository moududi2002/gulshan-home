import { and, eq, notInArray } from "drizzle-orm";
import type { Database } from "../db/client";
import { notifications, orderItems, orders, outboxEvents, supportTickets, users } from "../db/schema";
import { serverEnv } from "../env";
import { queueEmail } from "../notify/email";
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

/** Order lines and amounts as they are now, for a receipt email. */
async function receiptPayload(db: Database, orderId: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  const lines = await db
    .select({
      name: orderItems.nameSnapshot,
      label: orderItems.variantLabelSnapshot,
      quantity: orderItems.quantity,
      lineTotalPaisa: orderItems.lineTotalPaisa,
    })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.orderId, orderId),
        notInArray(orderItems.fulfilmentStatus, ["removed", "not_found", "substituted"]),
      ),
    );
  return {
    orderNo: o.orderNo,
    orderUrl: new URL(`/account/orders/${o.id}`, serverEnv().NEXT_PUBLIC_SITE_URL).toString(),
    lines,
    totals: {
      subtotalPaisa: o.subtotalPaisa,
      discountPaisa: o.discountPaisa,
      deliveryFeePaisa: o.deliveryFeePaisa,
      smallOrderFeePaisa: o.smallOrderFeePaisa,
      roundingPaisa: o.roundingPaisa,
      grandTotalPaisa: o.grandTotalPaisa,
    },
  };
}

/** One email per event to the customer's confirmed address (customers without one get none). */
function email(
  pick: (
    p: Record<string, unknown>,
  ) => { templateKey: string; data?: Record<string, unknown>; receipt?: boolean } | null,
): Handler {
  return async (db, ev) => {
    const choice = pick(ev.payload);
    if (!choice || typeof ev.payload.orderId !== "string") return;
    const [o] = await db
      .select({ userId: orders.userId, orderNo: orders.orderNo, email: users.email })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .where(eq(orders.id, ev.payload.orderId));
    if (!o?.email) return;
    const base = choice.receipt
      ? await receiptPayload(db, ev.payload.orderId)
      : {
          orderNo: o.orderNo,
          orderUrl: new URL(
            `/account/orders/${ev.payload.orderId}`,
            serverEnv().NEXT_PUBLIC_SITE_URL,
          ).toString(),
        };
    await queueEmail(db, {
      userId: o.userId,
      recipient: o.email,
      templateKey: choice.templateKey,
      payload: { ...base, ...choice.data },
      dedupeKey: `email:${ev.id}`,
    });
  };
}

/** An operations alert to STAFF_ALERT_EMAIL, when one is set. */
function staffAlert(title: string, detail: (p: Record<string, unknown>) => string): Handler {
  return async (db, ev) => {
    const to = serverEnv().STAFF_ALERT_EMAIL;
    if (!to || typeof ev.payload.orderId !== "string") return;
    const [o] = await db
      .select({ orderNo: orders.orderNo })
      .from(orders)
      .where(eq(orders.id, ev.payload.orderId));
    await queueEmail(db, {
      userId: null,
      recipient: to,
      templateKey: "staff_alert",
      payload: {
        title: `${title} · ${o?.orderNo ?? ""}`,
        detail: detail(ev.payload),
        link: new URL(`/ops/orders/${ev.payload.orderId}`, serverEnv().NEXT_PUBLIC_SITE_URL).toString(),
      },
      dedupeKey: `email:${ev.id}`,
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

/** A new support ticket: an alert to STAFF_ALERT_EMAIL, when one is set. */
const ticketOpened: Handler = async (db, ev) => {
  const to = serverEnv().STAFF_ALERT_EMAIL;
  if (!to || typeof ev.payload.ticketId !== "string") return;
  const [t] = await db
    .select({ ticketNo: supportTickets.ticketNo, subject: supportTickets.subject })
    .from(supportTickets)
    .where(eq(supportTickets.id, ev.payload.ticketId));
  if (!t) return;
  await queueEmail(db, {
    userId: null,
    recipient: to,
    templateKey: "staff_alert",
    payload: {
      title: `New support request · ${t.ticketNo}`,
      detail: `Subject: ${t.subject}`,
      link: new URL(`/support/tickets/${ev.payload.ticketId}`, serverEnv().NEXT_PUBLIC_SITE_URL).toString(),
    },
    dedupeKey: `email:${ev.id}`,
  });
};

/** Support replied to a customer: an in-app note and an SMS (one each per event). */
const ticketReplied: Handler = async (db, ev, now) => {
  if (typeof ev.payload.ticketId !== "string") return;
  const [t] = await db
    .select({ ticketNo: supportTickets.ticketNo, userId: supportTickets.userId, phone: users.phone })
    .from(supportTickets)
    .innerJoin(users, eq(users.id, supportTickets.userId))
    .where(eq(supportTickets.id, ev.payload.ticketId));
  if (!t?.userId) return;
  const payload = { ticketId: ev.payload.ticketId, ticketNo: t.ticketNo };
  await db
    .insert(notifications)
    .values({
      userId: t.userId,
      channel: "in_app",
      templateKey: "support_reply",
      payload,
      status: "sent",
      sentAt: now,
      dedupeKey: `in_app:${ev.id}`,
    })
    .onConflictDoNothing({ target: notifications.dedupeKey });
  await queueSms(db, {
    userId: t.userId,
    recipient: t.phone,
    templateKey: "support_reply",
    payload,
    dedupeKey: `sms:${ev.id}`,
  });
};

export const HANDLERS: Record<string, Handler> = {
  "support.ticket_opened": ticketOpened,
  "support.staff_replied": ticketReplied,
  "order.placed": all(
    inApp("order_placed", () => ({})),
    // An online-payment order is "placed" for the customer only once the payment is verified.
    sms((p) => (p.status === "placed" ? { templateKey: "order_placed" } : null)),
    email((p) => (p.status === "placed" ? { templateKey: "order_receipt", receipt: true } : null)),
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
    email((p) => (p.to === "delivered" ? { templateKey: "order_delivered", receipt: true } : null)),
  ),
  "payment.succeeded": all(
    sms((p) =>
      p.orderPlaced ? { templateKey: "payment_received", data: { amountPaisa: p.amountPaisa } } : null,
    ),
    email((p) => (p.orderPlaced ? { templateKey: "order_receipt", receipt: true } : null)),
  ),
  "payment.captured_after_close": staffAlert(
    "Payment arrived after the order closed",
    (p) => `PayStation confirmed a payment for an order that was ${String(p.status)}. Refund it in full.`,
  ),
  "payment.amount_mismatch": staffAlert(
    "Payment amount does not match",
    () => "PayStation reports a different amount than the order. The order was not placed; check it.",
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
    email((p) => ({ templateKey: "refund_succeeded", data: { amountPaisa: p.amountPaisa } })),
  ),
};
