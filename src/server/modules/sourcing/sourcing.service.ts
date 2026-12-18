import { and, asc, eq, inArray, notInArray, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { authorize, type Principal, requirePermission } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import { orderItems, orders, outboxEvents, sourcingRequests, storeOffers } from "../../db/schema";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { getSetting } from "../settings/settings.service";
import { recalcOrderTotals } from "../orders/totals";
import { transitionOrder } from "../orders/transition.service";

/**
 * Store side of an order: accept or reject the store's part, pick each line (found or not
 * found), mark the bags ready. Ops can remove a line. Stock moves with each step:
 * picked = reserved stock is sold; not found = the reservation is released and the offer's
 * free stock is set to zero.
 */

/** Order statuses in which stores work on an order. */
const STORE_VISIBLE = [
  "confirmed",
  "sourcing",
  "awaiting_customer_approval",
  "availability_confirmed",
  "packed",
] as const;
/** Line states that still hold a reservation. */
const HOLDING = ["pending", "allocated", "available", "price_changed"] as const;
/** Line states that count as resolved for "availability confirmed". */
const RESOLVED = ["picked", "removed", "substituted", "available"] as const;

export type Actor = { principal: Principal; meta?: RequestMeta };

export function audit(
  tx: DbOrTx,
  actor: Actor,
  action: string,
  targetType: string,
  targetId: string,
  after: Record<string, unknown>,
) {
  return writeAudit(tx, {
    action,
    actorUserId: actor.principal.userId,
    actorRole: actor.principal.roles.join(","),
    targetType,
    targetId,
    after,
    ip: actor.meta?.ip ?? null,
    userAgent: actor.meta?.userAgent ?? null,
    requestId: actor.meta?.requestId ?? null,
  });
}

// ---------- store queue ----------

export async function listStoreRequests(db: Database, principal: Principal, status?: string) {
  const scope = requirePermission(principal, "order_line:pick");
  if (scope !== "store" || principal.storeIds.length === 0) return { items: [] };
  const rows = await db
    .select({
      id: sourcingRequests.id,
      status: sourcingRequests.status,
      storeId: sourcingRequests.storeId,
      slaDueAt: sourcingRequests.slaDueAt,
      acceptedAt: sourcingRequests.acceptedAt,
      readyAt: sourcingRequests.readyAt,
      orderNo: orders.orderNo,
      orderStatus: orders.status,
      deliveryType: orders.deliveryType,
      slotStartsAt: orders.slotStartsAt,
    })
    .from(sourcingRequests)
    .innerJoin(orders, eq(orders.id, sourcingRequests.orderId))
    .where(
      and(
        inArray(sourcingRequests.storeId, principal.storeIds),
        inArray(orders.status, [...STORE_VISIBLE]),
        status
          ? eq(sourcingRequests.status, status as typeof sourcingRequests.$inferSelect.status)
          : undefined,
      ),
    )
    .orderBy(sql`coalesce(${orders.slotStartsAt}, ${orders.placedAt})`, asc(sourcingRequests.id))
    .limit(200);
  const ids = rows.map((r) => r.id);
  const items = ids.length
    ? await db
        .select({
          id: orderItems.id,
          sourcingRequestId: orderItems.sourcingRequestId,
          name: orderItems.nameSnapshot,
          variantLabel: orderItems.variantLabelSnapshot,
          sku: orderItems.skuSnapshot,
          soldBy: orderItems.soldBy,
          quantity: orderItems.quantity,
          estimatedWeightG: orderItems.estimatedWeightG,
          finalWeightG: orderItems.finalWeightG,
          fulfilmentStatus: orderItems.fulfilmentStatus,
        })
        .from(orderItems)
        .where(inArray(orderItems.sourcingRequestId, ids))
        .orderBy(asc(orderItems.createdAt), asc(orderItems.id))
    : [];
  // Stores see what to pick, never the customer's name, phone, address or selling prices.
  return { items: rows.map((r) => ({ ...r, lines: items.filter((i) => i.sourcingRequestId === r.id) })) };
}

async function lockRequest(tx: DbOrTx, actor: Actor, requestId: string) {
  const [row] = await tx
    .select({ req: sourcingRequests, orderStatus: orders.status, zoneId: orders.zoneId })
    .from(sourcingRequests)
    .innerJoin(orders, eq(orders.id, sourcingRequests.orderId))
    .where(eq(sourcingRequests.id, requestId))
    .for("update", { of: sourcingRequests });
  if (!row) throw new AppError("not_found", "Not found.");
  authorize(actor.principal, "order_line:pick", { storeIds: [row.req.storeId], zoneId: row.zoneId });
  if (!(STORE_VISIBLE as readonly string[]).includes(row.orderStatus))
    throw new AppError("not_found", "Not found.");
  return row;
}

export async function acceptRequest(db: Database, actor: Actor, requestId: string, now = new Date()) {
  const { orderId, orderStatus } = await db.transaction(async (tx) => {
    const { req, orderStatus } = await lockRequest(tx, actor, requestId);
    if (req.status !== "pending") throw new AppError("conflict", "This request was already answered.");
    await tx
      .update(sourcingRequests)
      .set({ status: "accepted", acceptedAt: now })
      .where(eq(sourcingRequests.id, req.id));
    await audit(tx, actor, "sourcing.accepted", "sourcing_request", req.id, { orderId: req.orderId });
    return { orderId: req.orderId, orderStatus };
  });
  // First store to accept moves a confirmed order into sourcing.
  if (orderStatus === "confirmed") await tryAuto(db, orderId, "sourcing", "store_accepted", now);
}

export async function rejectRequest(
  db: Database,
  actor: Actor,
  requestId: string,
  reason: string,
  now = new Date(),
) {
  await db.transaction(async (tx) => {
    const { req } = await lockRequest(tx, actor, requestId);
    if (!["pending", "accepted"].includes(req.status))
      throw new AppError("conflict", "This request can no longer be rejected.");
    const lines = await tx
      .select()
      .from(orderItems)
      .where(
        and(eq(orderItems.sourcingRequestId, req.id), inArray(orderItems.fulfilmentStatus, [...HOLDING])),
      );
    for (const l of lines) await releaseLine(tx, l.storeOfferId, l.quantity, false);
    // Lines go back to ops for another store.
    await tx
      .update(orderItems)
      .set({ fulfilmentStatus: "pending", storeId: null, storeOfferId: null, sourcingRequestId: null })
      .where(
        and(eq(orderItems.sourcingRequestId, req.id), inArray(orderItems.fulfilmentStatus, [...HOLDING])),
      );
    await tx
      .update(sourcingRequests)
      .set({ status: "rejected", note: reason })
      .where(eq(sourcingRequests.id, req.id));
    await tx.insert(outboxEvents).values({
      eventType: "sourcing.rejected",
      aggregateType: "order",
      aggregateId: req.orderId,
      payload: {
        orderId: req.orderId,
        sourcingRequestId: req.id,
        storeId: req.storeId,
        reason,
        at: now.toISOString(),
      },
    });
    await audit(tx, actor, "sourcing.rejected", "sourcing_request", req.id, { orderId: req.orderId, reason });
  });
}

export async function markReady(
  db: Database,
  actor: Actor,
  requestId: string,
  bagCount: number,
  now = new Date(),
) {
  await db.transaction(async (tx) => {
    const { req } = await lockRequest(tx, actor, requestId);
    if (!["accepted", "preparing"].includes(req.status))
      throw new AppError("conflict", "Accept the request first.");
    const open = await tx.$count(
      orderItems,
      and(
        eq(orderItems.sourcingRequestId, req.id),
        notInArray(orderItems.fulfilmentStatus, [...RESOLVED, "not_found"]),
      ),
    );
    if (open > 0)
      throw new AppError("conflict", "Pick every item first.", undefined, { reason: "items_unpicked" });
    await tx
      .update(sourcingRequests)
      .set({ status: "ready", readyAt: now, bagCount })
      .where(eq(sourcingRequests.id, req.id));
    await tx.insert(outboxEvents).values({
      eventType: "sourcing.ready",
      aggregateType: "order",
      aggregateId: req.orderId,
      payload: { orderId: req.orderId, sourcingRequestId: req.id, bagCount },
    });
  });
}

// ---------- lines ----------

export async function releaseLine(tx: DbOrTx, offerId: string | null, qty: number, noStockLeft: boolean) {
  if (!offerId) return;
  await tx
    .update(storeOffers)
    .set({
      reservedQty: sql`greatest(${storeOffers.reservedQty} - ${qty}, 0)`,
      // The shelf is empty: keep only what other orders already hold.
      ...(noStockLeft ? { stockQty: sql`greatest(${storeOffers.reservedQty} - ${qty}, 0)` } : {}),
    })
    .where(eq(storeOffers.id, offerId));
}

async function lockLine(tx: DbOrTx, itemId: string) {
  const [row] = await tx
    .select({ item: orderItems, order: orders })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(eq(orderItems.id, itemId))
    .for("update");
  if (!row) throw new AppError("not_found", "Not found.");
  return row;
}

export type PickInput = { result: "picked"; finalWeightG?: number } | { result: "not_found" };

/** Store marks a line: found (with the weight for weighed items) or not found. */
export async function pickLine(
  db: Database,
  actor: Actor,
  itemId: string,
  input: PickInput,
  now = new Date(),
) {
  const orderId = await db.transaction(async (tx) => {
    const { item, order } = await lockLine(tx, itemId);
    authorize(actor.principal, "order_line:pick", {
      storeIds: item.storeId ? [item.storeId] : [],
      zoneId: order.zoneId,
    });
    // Stores keep picking other items while the customer decides on a substitute.
    if (!["sourcing", "awaiting_customer_approval"].includes(order.status))
      throw new AppError("conflict", "This order is not being picked right now.");
    if (item.fulfilmentStatus !== "allocated")
      throw new AppError("conflict", "This item was already handled.");
    if (item.sourcingRequestId) {
      const [req] = await tx
        .select()
        .from(sourcingRequests)
        .where(eq(sourcingRequests.id, item.sourcingRequestId));
      if (req && req.status === "pending") throw new AppError("conflict", "Accept the request first.");
      if (req && req.status === "accepted") {
        await tx.update(sourcingRequests).set({ status: "preparing" }).where(eq(sourcingRequests.id, req.id));
      }
    }

    if (input.result === "picked") {
      let lineTotalPaisa = item.lineTotalPaisa;
      let finalWeightG: number | null = null;
      if (item.soldBy === "weight") {
        if (!input.finalWeightG) throw new AppError("bad_request", "Enter the weighed amount in grams.");
        finalWeightG = input.finalWeightG;
        const { weightTolerancePct } = await getSetting(tx, "substitution");
        const ordered = item.unitPricePaisa * item.quantity;
        const est = item.estimatedWeightG ?? finalWeightG;
        // Charged by actual weight, but never more than the tolerance above the ordered amount.
        // Prepaid orders never go above what was paid (owner, 2026-12-18): no tolerance upward.
        const byWeight = Math.round((ordered * finalWeightG) / est);
        const tolerance = order.paymentMethod === "cod" ? weightTolerancePct : 0;
        const cap = Math.round(ordered * (1 + tolerance / 100));
        lineTotalPaisa = Math.min(byWeight, cap);
      }
      if (item.storeOfferId) {
        await tx
          .update(storeOffers)
          .set({
            stockQty: sql`greatest(${storeOffers.stockQty} - ${item.quantity}, 0)`,
            reservedQty: sql`greatest(${storeOffers.reservedQty} - ${item.quantity}, 0)`,
            lastConfirmedAt: now,
          })
          .where(eq(storeOffers.id, item.storeOfferId));
      }
      await tx
        .update(orderItems)
        .set({ fulfilmentStatus: "picked", finalWeightG, lineTotalPaisa })
        .where(eq(orderItems.id, item.id));
    } else {
      await releaseLine(tx, item.storeOfferId, item.quantity, true);
      // "Don't substitute" lines are dropped straight away; others wait for ops to offer a substitute.
      const next = item.substitutionPreference === "no_substitute" ? "removed" : "not_found";
      await tx.update(orderItems).set({ fulfilmentStatus: next }).where(eq(orderItems.id, item.id));
      await tx.insert(outboxEvents).values({
        eventType: "order.item_not_found",
        aggregateType: "order",
        aggregateId: order.id,
        payload: { orderId: order.id, orderItemId: item.id, preference: item.substitutionPreference },
      });
    }
    await recalcOrderTotals(tx, order.id);
    await audit(tx, actor, `order_item.${input.result}`, "order_item", item.id, {
      orderId: order.id,
      ...input,
    });
    return order.id;
  });
  await maybeAvailabilityConfirmed(db, orderId, now);
}

/** Ops drop a line (not found and no acceptable substitute). */
export async function removeLine(
  db: Database,
  actor: Actor,
  itemId: string,
  reason: string,
  now = new Date(),
) {
  const orderId = await db.transaction(async (tx) => {
    const { item, order } = await lockLine(tx, itemId);
    authorize(actor.principal, "order:transition:ops", { zoneId: order.zoneId });
    if (!["sourcing", "awaiting_customer_approval"].includes(order.status)) {
      throw new AppError("conflict", "Items can only be removed while the order is being sourced.");
    }
    if (!["allocated", "pending", "not_found", "price_changed"].includes(item.fulfilmentStatus)) {
      throw new AppError("conflict", "This item can no longer be removed.");
    }
    if ((HOLDING as readonly string[]).includes(item.fulfilmentStatus)) {
      await releaseLine(tx, item.storeOfferId, item.quantity, false);
    }
    await tx.update(orderItems).set({ fulfilmentStatus: "removed" }).where(eq(orderItems.id, item.id));
    await recalcOrderTotals(tx, order.id);
    await audit(tx, actor, "order_item.removed", "order_item", item.id, { orderId: order.id, reason });
    return order.id;
  });
  await maybeAvailabilityConfirmed(db, orderId, now);
}

export async function maybeAvailabilityConfirmed(db: Database, orderId: string, now: Date) {
  const [o] = await db.select({ status: orders.status }).from(orders).where(eq(orders.id, orderId));
  if (o?.status !== "sourcing") return;
  const open = await db.$count(
    orderItems,
    and(eq(orderItems.orderId, orderId), notInArray(orderItems.fulfilmentStatus, [...RESOLVED])),
  );
  const kept = await db.$count(
    orderItems,
    and(eq(orderItems.orderId, orderId), notInArray(orderItems.fulfilmentStatus, ["removed"])),
  );
  // An order with every line removed stays for ops to cancel and tell the customer.
  if (open === 0 && kept > 0) await tryAuto(db, orderId, "availability_confirmed", "all_items_resolved", now);
}

export async function tryAuto(
  db: Database,
  orderId: string,
  to: "sourcing" | "availability_confirmed" | "awaiting_customer_approval",
  label: string,
  now: Date,
) {
  try {
    await transitionOrder(db, { kind: "system", label }, orderId, { to }, undefined, now);
  } catch (err) {
    if (!(err instanceof AppError)) throw err; // someone moved it first: fine
  }
}
