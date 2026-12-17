import { and, eq, inArray, lt, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { authorize, type Principal, requirePermission } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import {
  deliverySlots,
  orderItems,
  orders,
  orderStatusHistory,
  outboxEvents,
  payments,
  productSubstitutions,
  sourcingRequests,
  storeOffers,
} from "../../db/schema";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { voidRedemption } from "../coupons/coupons.service";
import { getSetting } from "../settings/settings.service";
import { actorMayMove, isKnownTransition, type OrderStatus, RELEASING } from "./order-state";

/**
 * The only way an order changes status (ecommerce skill rule 4). In one transaction:
 * lock the order, check the move and the actor, run guards, apply side effects on stock,
 * slot, sourcing and payment, write status history, an outbox event and (for staff) an audit row.
 */

export type TransitionActor =
  | { kind: "customer"; userId: string }
  | { kind: "staff"; principal: Principal; override?: boolean }
  /** A rider on their own assignment (the delivery service checks the assignment). */
  | { kind: "rider"; principal: Principal }
  | { kind: "system"; label: string };

export type TransitionInput = {
  to: OrderStatus;
  reason?: string | null;
  /** Optimistic lock: the `version` the caller last saw. */
  expectedVersion?: number;
};

type OrderRow = typeof orders.$inferSelect;

function actorRole(actor: TransitionActor): string {
  if (actor.kind === "customer") return "customer";
  if (actor.kind === "system") return "system";
  return actor.principal.roles.join(",");
}

function actorUserId(actor: TransitionActor): string | null {
  if (actor.kind === "customer") return actor.userId;
  if (actor.kind === "staff" || actor.kind === "rider") return actor.principal.userId;
  return null;
}

/** Who may make this move on this order; throws 404 / 403 / 409 / 400. */
function checkActor(actor: TransitionActor, order: OrderRow, input: TransitionInput) {
  const from = order.status;
  const to = input.to;
  if (actor.kind === "customer") {
    if (order.userId !== actor.userId) throw new AppError("not_found", "Order not found.");
    if (!actorMayMove("customer", from, to)) {
      throw new AppError(
        "conflict",
        "This order can no longer be cancelled online. Please contact support.",
        undefined,
        {
          reason: "invalid_transition",
          from,
          to,
        },
      );
    }
    return;
  }
  if (actor.kind === "system") {
    if (!actorMayMove("system", from, to)) throw invalid(from, to);
    return;
  }
  if (actor.kind === "rider") {
    requirePermission(actor.principal, "delivery:update");
    if (!actorMayMove("rider", from, to)) throw invalid(from, to);
    return;
  }
  const target = { zoneId: order.zoneId };
  if (actor.override) {
    authorize(actor.principal, "order:override_status", target);
    if (!isKnownTransition(from, to)) throw invalid(from, to);
    if (!input.reason || input.reason.trim().length < 10) {
      throw new AppError("bad_request", "An override needs a reason of at least 10 characters.");
    }
    return;
  }
  authorize(actor.principal, "order:transition:ops", target);
  if (to === "cancelled") {
    authorize(actor.principal, "order:cancel", target);
    if (!input.reason || input.reason.trim().length < 3)
      throw new AppError("bad_request", "Give a reason for cancelling.");
  }
  if (!actorMayMove("ops", from, to)) throw invalid(from, to);
}

const invalid = (from: OrderStatus, to: OrderStatus) =>
  new AppError("conflict", `An order cannot move from ${from} to ${to}.`, undefined, {
    reason: "invalid_transition",
    from,
    to,
  });

/** Business preconditions that must hold before the move. */
async function checkGuards(tx: DbOrTx, order: OrderRow, to: OrderStatus) {
  if (order.status === "pending_payment" && to === "placed") {
    const paid = await tx.$count(
      payments,
      and(
        eq(payments.orderId, order.id),
        eq(payments.status, "succeeded"),
        sql`${payments.verifiedAt} is not null`,
      ),
    );
    if (paid === 0)
      throw new AppError("conflict", "Payment has not been verified.", undefined, {
        reason: "payment_not_verified",
      });
  }
  if (to === "sourcing" && order.status === "confirmed") {
    const unallocated = await tx.$count(
      orderItems,
      and(eq(orderItems.orderId, order.id), sql`${orderItems.storeId} is null`),
    );
    if (unallocated > 0)
      throw new AppError("conflict", "Every item needs a store first.", undefined, {
        reason: "unallocated_items",
      });
  }
  if (to === "availability_confirmed") {
    const open = await tx.$count(
      orderItems,
      and(
        eq(orderItems.orderId, order.id),
        inArray(orderItems.fulfilmentStatus, ["pending", "allocated", "price_changed", "not_found"]),
      ),
    );
    const openSubs = await tx
      .select({ id: productSubstitutions.id })
      .from(productSubstitutions)
      .innerJoin(orderItems, eq(orderItems.id, productSubstitutions.orderItemId))
      .where(and(eq(orderItems.orderId, order.id), eq(productSubstitutions.status, "proposed")));
    if (open > 0 || openSubs.length > 0) {
      throw new AppError("conflict", "Some items are not resolved yet.", undefined, {
        reason: "items_unresolved",
      });
    }
  }
}

/** Gives back reserved stock and the slot place, and stops store work. Runs once per order. */
async function releaseHolds(tx: DbOrTx, order: OrderRow) {
  const held = await tx
    .select({ offerId: orderItems.storeOfferId, qty: orderItems.quantity })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.orderId, order.id),
        inArray(orderItems.fulfilmentStatus, ["pending", "allocated", "available", "price_changed"]),
        sql`${orderItems.storeOfferId} is not null`,
      ),
    );
  for (const h of held) {
    await tx
      .update(storeOffers)
      .set({ reservedQty: sql`greatest(${storeOffers.reservedQty} - ${h.qty}, 0)` })
      .where(eq(storeOffers.id, h.offerId!));
  }
  if (order.slotId) {
    await tx
      .update(deliverySlots)
      .set({ booked: sql`greatest(${deliverySlots.booked} - 1, 0)` })
      .where(eq(deliverySlots.id, order.slotId));
  }
  await tx
    .update(sourcingRequests)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(sourcingRequests.orderId, order.id),
        inArray(sourcingRequests.status, ["pending", "accepted", "preparing", "ready"]),
      ),
    );
  await tx
    .update(productSubstitutions)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(productSubstitutions.status, "proposed"),
        inArray(
          productSubstitutions.orderItemId,
          tx.select({ id: orderItems.id }).from(orderItems).where(eq(orderItems.orderId, order.id)),
        ),
      ),
    );
  // The coupon use is given back.
  await voidRedemption(tx, order.id);
  // Unpaid attempts are closed. A verified online payment stays as it is: the refund flow handles it.
  await tx
    .update(payments)
    .set({ status: "cancelled" })
    .where(and(eq(payments.orderId, order.id), inArray(payments.status, ["initiated", "pending"])));
}

/** Delivered: reserved stock becomes sold stock (for lines not already committed at pick time). */
async function commitStock(tx: DbOrTx, order: OrderRow) {
  const lines = await tx
    .select({ id: orderItems.id, offerId: orderItems.storeOfferId, qty: orderItems.quantity })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.orderId, order.id),
        inArray(orderItems.fulfilmentStatus, ["pending", "allocated", "available", "price_changed"]),
      ),
    );
  for (const l of lines) {
    if (l.offerId) {
      await tx
        .update(storeOffers)
        .set({
          stockQty: sql`greatest(${storeOffers.stockQty} - ${l.qty}, 0)`,
          reservedQty: sql`greatest(${storeOffers.reservedQty} - ${l.qty}, 0)`,
        })
        .where(eq(storeOffers.id, l.offerId));
    }
    await tx.update(orderItems).set({ fulfilmentStatus: "picked" }).where(eq(orderItems.id, l.id));
  }
}

export async function transitionOrder(
  db: DbOrTx,
  actor: TransitionActor,
  orderId: string,
  input: TransitionInput,
  meta?: RequestMeta,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) throw new AppError("not_found", "Order not found.");
    if (input.expectedVersion !== undefined && input.expectedVersion !== order.version) {
      throw new AppError(
        "conflict",
        "This order was changed by someone else. Reload and try again.",
        undefined,
        {
          reason: "stale_version",
          version: order.version,
          status: order.status,
        },
      );
    }
    checkActor(actor, order, input);
    await checkGuards(tx, order, input.to);

    const from = order.status;
    const to = input.to;
    if (RELEASING.has(to)) await releaseHolds(tx, order);
    if (to === "delivered") await commitStock(tx, order);

    const reason = input.reason?.trim() || null;
    const [updated] = await tx
      .update(orders)
      .set({
        status: to,
        version: order.version + 1,
        ...(to === "confirmed" ? { confirmedAt: now } : {}),
        ...(to === "delivered" ? { deliveredAt: now } : {}),
        ...(to === "cancelled" ? { cancelledAt: now, cancelReason: reason } : {}),
      })
      .where(eq(orders.id, order.id))
      .returning();

    const role = actorRole(actor);
    const override = actor.kind === "staff" && actor.override === true;
    await tx.insert(orderStatusHistory).values({
      orderId: order.id,
      fromStatus: from,
      toStatus: to,
      actorUserId: actorUserId(actor),
      actorRole: actor.kind === "system" ? `system:${actor.label}` : role,
      reason,
      metadata: override ? { override: true } : null,
    });
    await tx.insert(outboxEvents).values({
      eventType: "order.status_changed",
      aggregateType: "order",
      aggregateId: order.id,
      payload: { orderId: order.id, orderNo: order.orderNo, from, to, actor: actor.kind },
    });
    if (actor.kind !== "system") {
      await writeAudit(tx, {
        action: override ? "order.status_overridden" : `order.${to}`,
        actorUserId: actorUserId(actor),
        actorRole: role,
        targetType: "order",
        targetId: order.id,
        before: { status: from, version: order.version },
        after: { status: to, version: updated.version, reason },
        ip: meta?.ip ?? null,
        userAgent: meta?.userAgent ?? null,
        requestId: meta?.requestId ?? null,
      });
    }
    return { id: updated.id, orderNo: updated.orderNo, status: updated.status, version: updated.version };
  });
}

/**
 * Worker job: online orders still unpaid after `sla_timers.onlinePaymentPendingMinutes`
 * move to payment_failed, which releases their stock and slot. Returns how many moved.
 */
export async function expireUnpaidOrders(db: Database, now = new Date()): Promise<number> {
  const { onlinePaymentPendingMinutes } = await getSetting(db, "sla_timers");
  const cutoff = new Date(now.getTime() - onlinePaymentPendingMinutes * 60_000);
  const stale = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.status, "pending_payment"), lt(orders.placedAt, cutoff)));
  let moved = 0;
  for (const o of stale) {
    try {
      await transitionOrder(
        db,
        { kind: "system", label: "payment_timeout" },
        o.id,
        { to: "payment_failed", reason: "payment timeout" },
        undefined,
        now,
      );
      moved += 1;
    } catch (err) {
      // Paid or changed in the meantime: leave it.
      if (!(err instanceof AppError)) throw err;
    }
  }
  return moved;
}
