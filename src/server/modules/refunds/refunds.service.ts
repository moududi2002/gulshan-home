import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { authorize, type Principal, requirePermission } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import { orders, outboxEvents, payments, refunds } from "../../db/schema";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { approveRefund, requestRefund } from "../finance/finance.service";
import { transitionOrder } from "../orders/transition.service";

/**
 * Ops refund flow on top of the finance service (ADR 0012):
 * request (refund:create, zone) → approval above the policy threshold (refund:approve,
 * a different person) → money returned → recorded as succeeded.
 *
 * Refunds recorded by hand, with a reference: COD (cash or a manual transfer) and PayStation,
 * whose API has no refund call: the money is sent back from the PayStation merchant panel
 * and its reference recorded here (ADR 0020). Other gateways have no integration and wait.
 */

export type StaffActor = { principal: Principal; meta?: RequestMeta };
const asFinanceActor = (p: Principal) => ({ userId: p.userId, role: p.roles.join(",") });
const CAPTURED = ["succeeded", "partially_refunded"] as const;
/** Providers whose refunds are paid outside the app and recorded by reference. */
const MANUAL_REFUND_PROVIDERS = new Set(["cod", "paystation"]);
/** Order statuses that move to refund_pending once a refund is opened. */
const ENDED = ["cancelled", "returned"] as const;

function audit(
  tx: DbOrTx,
  actor: StaffActor,
  action: string,
  refundId: string,
  after: Record<string, unknown>,
) {
  return writeAudit(tx, {
    action,
    actorUserId: actor.principal.userId,
    actorRole: actor.principal.roles.join(","),
    targetType: "refund",
    targetId: refundId,
    after,
    ip: actor.meta?.ip ?? null,
    userAgent: actor.meta?.userAgent ?? null,
    requestId: actor.meta?.requestId ?? null,
  });
}

async function orderOf(db: DbOrTx, orderId: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId));
  if (!o) throw new AppError("not_found", "Not found.");
  return o;
}

async function refundWithOrder(db: DbOrTx, refundId: string) {
  const [row] = await db
    .select({
      refund: refunds,
      zoneId: orders.zoneId,
      orderStatus: orders.status,
      provider: payments.provider,
    })
    .from(refunds)
    .innerJoin(orders, eq(orders.id, refunds.orderId))
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(eq(refunds.id, refundId));
  if (!row) throw new AppError("not_found", "Not found.");
  return row;
}

async function moveOrder(db: Database, orderId: string, to: "refund_pending" | "refunded", label: string) {
  try {
    await transitionOrder(db, { kind: "system", label }, orderId, { to });
  } catch (err) {
    if (!(err instanceof AppError)) throw err; // not in a state that moves: fine
  }
}

export async function createOrderRefund(
  db: Database,
  actor: StaffActor,
  orderId: string,
  input: { amountPaisa: number; reason: string; idempotencyKey: string },
) {
  const order = await orderOf(db, orderId);
  authorize(actor.principal, "refund:create", { zoneId: order.zoneId });
  const [payment] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, orderId), inArray(payments.status, [...CAPTURED])))
    .orderBy(desc(payments.createdAt))
    .limit(1);
  if (!payment)
    throw new AppError("conflict", "This order has no payment to refund.", undefined, { reason: "not_paid" });
  const [{ open }] = await db
    .select({ open: sql<number>`coalesce(sum(${refunds.amountPaisa}), 0)::bigint` })
    .from(refunds)
    .where(and(eq(refunds.paymentId, payment.id), sql`${refunds.status} not in ('failed', 'rejected')`));
  const left = payment.amountPaisa - Number(open);
  if (input.amountPaisa > left)
    throw new AppError("bad_request", "The refund is more than what is left to refund.", undefined, {
      refundablePaisa: left,
    });
  const refund = await requestRefund(db, asFinanceActor(actor.principal), {
    paymentId: payment.id,
    amountPaisa: input.amountPaisa,
    reason: input.reason,
    // Keys are per order, so two orders can never share one.
    idempotencyKey: `refund:${orderId}:${input.idempotencyKey}`,
  });
  if ((ENDED as readonly string[]).includes(order.status))
    await moveOrder(db, orderId, "refund_pending", "refund_opened");
  return refund;
}

export async function approveOrderRefund(db: Database, actor: StaffActor, refundId: string) {
  const r = await refundWithOrder(db, refundId);
  authorize(actor.principal, "refund:approve", { zoneId: r.zoneId });
  if (!r.refund.requiresApproval) throw new AppError("conflict", "This refund does not need approval.");
  return approveRefund(db, asFinanceActor(actor.principal), refundId);
}

export async function rejectOrderRefund(db: Database, actor: StaffActor, refundId: string, reason: string) {
  const { zoneId } = await refundWithOrder(db, refundId);
  authorize(actor.principal, "refund:approve", { zoneId });
  return db.transaction(async (tx) => {
    const [row] = await tx
      .update(refunds)
      .set({ status: "rejected", failureReason: reason })
      .where(and(eq(refunds.id, refundId), eq(refunds.status, "requested")))
      .returning();
    if (!row) throw new AppError("conflict", "Only requested refunds can be rejected.");
    await audit(tx, actor, "refund.rejected", refundId, { reason });
    return row;
  });
}

/** Records a refund as paid back (cash, manual transfer or PayStation panel), with its reference. */
export async function completeOrderRefund(
  db: Database,
  actor: StaffActor,
  refundId: string,
  input: { reference: string },
  now = new Date(),
) {
  const head = await refundWithOrder(db, refundId);
  authorize(actor.principal, "refund:create", { zoneId: head.zoneId });
  if (!MANUAL_REFUND_PROVIDERS.has(head.provider)) {
    throw new AppError(
      "service_unavailable",
      "Gateway refunds are sent through the payment gateway, which is not connected yet.",
      undefined,
      { reason: "gateway_not_connected" },
    );
  }
  const result = await db.transaction(async (tx) => {
    const [r] = await tx.select().from(refunds).where(eq(refunds.id, refundId)).for("update");
    if (!["requested", "approved"].includes(r.status))
      throw new AppError("conflict", "This refund is already closed.");
    if (r.requiresApproval && !r.approvedBy)
      throw new AppError("conflict", "This refund needs approval first.", undefined, {
        reason: "needs_approval",
      });
    await tx.update(refunds).set({ status: "processing" }).where(eq(refunds.id, r.id));
    const [done] = await tx
      .update(refunds)
      .set({ status: "succeeded", providerRefundId: input.reference, completedAt: now })
      .where(eq(refunds.id, r.id))
      .returning();
    const [p] = await tx.select().from(payments).where(eq(payments.id, r.paymentId)).for("update");
    const [{ paid }] = await tx
      .select({ paid: sql<number>`coalesce(sum(${refunds.amountPaisa}), 0)::bigint` })
      .from(refunds)
      .where(and(eq(refunds.paymentId, p.id), eq(refunds.status, "succeeded")));
    const full = Number(paid) >= p.amountPaisa;
    await tx
      .update(payments)
      .set({ status: full ? "refunded" : "partially_refunded" })
      .where(eq(payments.id, p.id));
    await tx.insert(outboxEvents).values({
      eventType: "refund.succeeded",
      aggregateType: "order",
      aggregateId: r.orderId,
      payload: { orderId: r.orderId, refundId: r.id, amountPaisa: r.amountPaisa, fully: full },
    });
    await audit(tx, actor, "refund.completed", r.id, {
      reference: input.reference,
      amountPaisa: r.amountPaisa,
    });
    return { refund: done, full };
  });
  if (result.full && head.orderStatus === "refund_pending")
    await moveOrder(db, head.refund.orderId, "refunded", "refund_completed");
  else if (head.orderStatus === "refund_pending") {
    // A partial refund closes the order's refund step once nothing else is open.
    const openLeft = await db.$count(
      refunds,
      and(
        eq(refunds.orderId, head.refund.orderId),
        inArray(refunds.status, ["requested", "approved", "processing"]),
      ),
    );
    if (openLeft === 0) await moveOrder(db, head.refund.orderId, "refunded", "refund_completed");
  }
  return result.refund;
}

export async function listRefunds(
  db: Database,
  principal: Principal,
  filter: { status?: (typeof refunds.$inferSelect)["status"]; orderId?: string },
) {
  const scope = requirePermission(principal, "refund:create");
  if (scope === "zone" && principal.zoneIds.length === 0) return { items: [] };
  const items = await db
    .select({
      id: refunds.id,
      orderId: refunds.orderId,
      orderNo: orders.orderNo,
      provider: payments.provider,
      amountPaisa: refunds.amountPaisa,
      reason: refunds.reason,
      status: refunds.status,
      requiresApproval: refunds.requiresApproval,
      requestedBy: refunds.requestedBy,
      approvedBy: refunds.approvedBy,
      createdAt: refunds.createdAt,
      completedAt: refunds.completedAt,
    })
    .from(refunds)
    .innerJoin(orders, eq(orders.id, refunds.orderId))
    .innerJoin(payments, eq(payments.id, refunds.paymentId))
    .where(
      and(
        scope === "zone" ? inArray(orders.zoneId, principal.zoneIds) : undefined,
        filter.status ? eq(refunds.status, filter.status) : undefined,
        filter.orderId ? eq(refunds.orderId, filter.orderId) : undefined,
      ),
    )
    .orderBy(desc(refunds.createdAt))
    .limit(200);
  return { items };
}
