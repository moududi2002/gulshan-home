import { and, asc, desc, eq, inArray, isNull, lte, notInArray, sql } from "drizzle-orm";
import { authorize, type Principal } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import {
  categories,
  orderItems,
  orders,
  outboxEvents,
  products,
  productSubstitutions,
  productVariants,
  sourcingRequests,
  storeOffers,
  stores,
} from "../../db/schema";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { recalcOrderTotals } from "../orders/totals";
import { getSetting } from "../settings/settings.service";
import { type Actor, audit, maybeAvailabilityConfirmed, releaseLine, tryAuto } from "./sourcing.service";

/**
 * Substitutions and price changes (PRD "Substitution ও price change", Q13).
 *
 * Ops propose, for one line, either a replacement product (the line was not found) or a new
 * price for the same item. Whether the customer must approve depends on their preference:
 * - price change: only a higher price needs approval; a lower one is applied at once.
 * - best match: applied at once unless the line costs more than `bestMatchMaxPriceIncreasePct` extra.
 * - specific item: applied at once if it is the customer's chosen item within the same limit.
 * - call me: always waits for a decision (ops record it after the call).
 * Prepaid (online) orders: nothing that raises the line is allowed, because the customer has
 * already paid and we never ask for more (owner, 2026-12-18). Only equal or cheaper items.
 * A proposal that waits moves the order to `awaiting_customer_approval`. If nobody decides
 * within `approvalTimeoutMinutes`, it expires and the line is dropped; the order continues.
 */

const OPEN_ORDER = ["sourcing", "awaiting_customer_approval"] as const;

export type ProposeInput =
  | { kind: "replacement"; variantId: string; quantity: number; note?: string }
  | { kind: "price_change"; unitPricePaisa: number; note?: string };

export type Decider =
  | { kind: "customer"; principal: Principal; meta?: RequestMeta }
  | { kind: "staff"; principal: Principal; meta?: RequestMeta; note: string }
  | { kind: "system" };

type Sub = typeof productSubstitutions.$inferSelect;
type Item = typeof orderItems.$inferSelect;
type OrderRow = typeof orders.$inferSelect;

async function lockItem(tx: DbOrTx, itemId: string) {
  const [row] = await tx
    .select({ item: orderItems, order: orders })
    .from(orderItems)
    .innerJoin(orders, eq(orders.id, orderItems.orderId))
    .where(eq(orderItems.id, itemId))
    .for("update");
  if (!row) throw new AppError("not_found", "Not found.");
  return row;
}

async function sellableVariant(tx: DbOrTx, variantId: string) {
  const [v] = await tx
    .select({
      id: productVariants.id,
      productId: products.id,
      nameEn: products.nameEn,
      label: productVariants.label,
      sku: productVariants.sku,
      soldBy: productVariants.soldBy,
      netQty: productVariants.netQty,
      unit: productVariants.unit,
      pricePaisa: productVariants.pricePaisa,
      maxPerOrder: productVariants.maxPerOrder,
    })
    .from(productVariants)
    .innerJoin(products, eq(products.id, productVariants.productId))
    .innerJoin(categories, eq(categories.id, products.categoryId))
    .where(
      and(
        eq(productVariants.id, variantId),
        eq(productVariants.isActive, true),
        isNull(productVariants.deletedAt),
        eq(products.isActive, true),
        isNull(products.deletedAt),
        eq(categories.isActive, true),
        isNull(categories.deletedAt),
      ),
    );
  return v ?? null;
}

/** Best store offer for a replacement: a store already in the order first, then most free stock. */
async function findOffer(tx: DbOrTx, order: OrderRow, variantId: string, qty: number, lock: boolean) {
  const closed = tx
    .select({ storeId: sourcingRequests.storeId })
    .from(sourcingRequests)
    .where(
      and(
        eq(sourcingRequests.orderId, order.id),
        inArray(sourcingRequests.status, ["rejected", "cancelled"]),
      ),
    );
  const inOrder = sql<boolean>`exists (select 1 from ${sourcingRequests} sr
    where sr.order_id = ${order.id} and sr.store_id = ${storeOffers.storeId})`;
  const q = tx
    .select({
      offerId: storeOffers.id,
      storeId: storeOffers.storeId,
      costPricePaisa: storeOffers.costPricePaisa,
    })
    .from(storeOffers)
    .innerJoin(stores, eq(stores.id, storeOffers.storeId))
    .where(
      and(
        eq(storeOffers.variantId, variantId),
        eq(storeOffers.isActive, true),
        eq(stores.status, "active"),
        eq(stores.zoneId, order.zoneId),
        sql`${storeOffers.stockQty} - ${storeOffers.reservedQty} >= ${qty}`,
        notInArray(storeOffers.storeId, closed),
      ),
    )
    .orderBy(
      desc(inOrder),
      desc(sql`${storeOffers.stockQty} - ${storeOffers.reservedQty}`),
      asc(storeOffers.id),
    )
    .limit(1);
  const [offer] = lock ? await q.for("update", { of: storeOffers }) : await q;
  return offer ?? null;
}

function estimatedGrams(netQty: number, unit: string, quantity: number): number | null {
  if (unit === "g") return netQty * quantity;
  if (unit === "kg") return netQty * 1000 * quantity;
  return null;
}

// ---------- propose ----------

export async function proposeSubstitution(
  db: Database,
  actor: Actor,
  itemId: string,
  input: ProposeInput,
  now = new Date(),
) {
  const result = await db.transaction(async (tx) => {
    const { item, order } = await lockItem(tx, itemId);
    authorize(actor.principal, "order:transition:ops", { zoneId: order.zoneId });
    if (!(OPEN_ORDER as readonly string[]).includes(order.status))
      throw new AppError("conflict", "Substitutes can only be offered while the order is being sourced.");
    const open = await tx.$count(
      productSubstitutions,
      and(eq(productSubstitutions.orderItemId, item.id), eq(productSubstitutions.status, "proposed")),
    );
    if (open > 0) throw new AppError("conflict", "This item already has an open proposal.");
    const { approvalTimeoutMinutes, bestMatchMaxPriceIncreasePct } = await getSetting(tx, "substitution");
    const withinLimit = (diff: number) =>
      diff <= Math.floor((item.lineTotalPaisa * bestMatchMaxPriceIncreasePct) / 100);

    let values: Omit<typeof productSubstitutions.$inferInsert, "orderItemId" | "originalVariantId">;
    if (input.kind === "replacement") {
      if (item.fulfilmentStatus !== "not_found")
        throw new AppError("conflict", "Only an item the store could not find can be replaced.");
      if (item.substitutionPreference === "no_substitute")
        throw new AppError("conflict", "The customer asked for no substitutes.");
      if (input.variantId === item.variantId)
        throw new AppError("bad_request", "Choose a different product as the substitute.");
      const v = await sellableVariant(tx, input.variantId);
      if (!v) throw new AppError("bad_request", "This product cannot be sold right now.");
      if (input.quantity > v.maxPerOrder)
        throw new AppError("bad_request", `At most ${v.maxPerOrder} of this product per order.`);
      if (!(await findOffer(tx, order, v.id, input.quantity, false)))
        throw new AppError("conflict", "No store in this area has enough of it.", undefined, {
          reason: "out_of_stock",
        });
      const diff = v.pricePaisa * input.quantity - item.lineTotalPaisa;
      const pref = item.substitutionPreference;
      const requiresApproval =
        pref === "call_me" ||
        !withinLimit(diff) ||
        (pref === "specific_item" && item.substituteVariantId !== v.id);
      values = {
        replacementVariantId: v.id,
        replacementQuantity: input.quantity,
        replacementUnitPricePaisa: v.pricePaisa,
        priceDiffPaisa: diff,
        requiresApproval,
      };
    } else {
      if (item.fulfilmentStatus !== "allocated")
        throw new AppError("conflict", "Only an item that is not picked yet can change price.");
      if (input.unitPricePaisa === item.unitPricePaisa)
        throw new AppError("bad_request", "The new price is the same as the old one.");
      const newTotal = Math.round((item.lineTotalPaisa * input.unitPricePaisa) / item.unitPricePaisa);
      const diff = newTotal - item.lineTotalPaisa;
      values = {
        replacementVariantId: null,
        replacementQuantity: null,
        replacementUnitPricePaisa: input.unitPricePaisa,
        priceDiffPaisa: diff,
        requiresApproval: diff > 0,
      };
    }

    if (order.paymentMethod !== "cod" && (values.priceDiffPaisa ?? 0) > 0) {
      throw new AppError(
        "conflict",
        "This order is paid online: offer only an item that costs the same or less.",
        undefined,
        { reason: "prepaid_no_increase", priceDiffPaisa: values.priceDiffPaisa },
      );
    }
    const expiresAt = values.requiresApproval
      ? new Date(now.getTime() + approvalTimeoutMinutes * 60_000)
      : null;
    const [sub] = await tx
      .insert(productSubstitutions)
      .values({
        ...values,
        orderItemId: item.id,
        originalVariantId: item.variantId,
        proposedBy: actor.principal.userId,
        expiresAt,
        note: input.note ?? null,
      })
      .returning();
    await audit(tx, actor, "substitution.proposed", "product_substitution", sub.id, {
      orderId: order.id,
      orderItemId: item.id,
      ...values,
    });

    if (!sub.requiresApproval) {
      await applyDecision(tx, sub, item, order, true, actor.principal.userId, now);
      return { sub: { ...sub, status: "accepted" as const }, orderId: order.id, waits: false };
    }
    await tx
      .update(orderItems)
      .set({
        needsCustomerApproval: true,
        ...(input.kind === "price_change" ? { fulfilmentStatus: "price_changed" as const } : {}),
      })
      .where(eq(orderItems.id, item.id));
    await tx
      .update(orders)
      .set({
        approvalExpiresAt: sql`least(coalesce(${orders.approvalExpiresAt}, ${expiresAt}), ${expiresAt})`,
      })
      .where(eq(orders.id, order.id));
    await tx.insert(outboxEvents).values({
      eventType: "order.approval_requested",
      aggregateType: "order",
      aggregateId: order.id,
      payload: {
        orderId: order.id,
        orderNo: order.orderNo,
        substitutionId: sub.id,
        priceDiffPaisa: sub.priceDiffPaisa,
        expiresAt: expiresAt!.toISOString(),
      },
    });
    return { sub, orderId: order.id, waits: true };
  });
  if (result.waits)
    await tryAuto(db, result.orderId, "awaiting_customer_approval", "approval_requested", now);
  else await maybeAvailabilityConfirmed(db, result.orderId, now);
  return result.sub;
}

// ---------- decide ----------

/** Applies an accepted or declined proposal to the order lines, inside the caller's transaction. */
async function applyDecision(
  tx: DbOrTx,
  sub: Sub,
  item: Item,
  order: OrderRow,
  accept: boolean,
  decidedBy: string | null,
  now: Date,
  status: "accepted" | "rejected" | "expired" = accept ? "accepted" : "rejected",
) {
  if (accept && sub.replacementVariantId) {
    const qty = sub.replacementQuantity ?? 1;
    const v = await sellableVariant(tx, sub.replacementVariantId);
    const offer = v ? await findOffer(tx, order, v.id, qty, true) : null;
    if (!v || !offer)
      throw new AppError("conflict", "Sorry, the substitute just ran out.", undefined, {
        reason: "out_of_stock",
      });
    await tx
      .update(storeOffers)
      .set({ reservedQty: sql`${storeOffers.reservedQty} + ${qty}` })
      .where(eq(storeOffers.id, offer.offerId));
    // The store's part of the order: reuse it (and reopen it if bagged), or start a new one.
    const [existing] = await tx
      .select()
      .from(sourcingRequests)
      .where(and(eq(sourcingRequests.orderId, order.id), eq(sourcingRequests.storeId, offer.storeId)));
    let requestId: string;
    if (existing) {
      requestId = existing.id;
      if (existing.status === "ready")
        await tx
          .update(sourcingRequests)
          .set({ status: "preparing", readyAt: null })
          .where(eq(sourcingRequests.id, existing.id));
    } else {
      const { storeAcceptMinutes } = await getSetting(tx, "sla_timers");
      const [r] = await tx
        .insert(sourcingRequests)
        .values({
          orderId: order.id,
          storeId: offer.storeId,
          slaDueAt: new Date(now.getTime() + storeAcceptMinutes * 60_000),
        })
        .returning();
      requestId = r.id;
    }
    await tx.insert(orderItems).values({
      orderId: order.id,
      productId: v.productId,
      variantId: v.id,
      storeId: offer.storeId,
      storeOfferId: offer.offerId,
      sourcingRequestId: requestId,
      substitutesItemId: item.id,
      nameSnapshot: v.nameEn,
      variantLabelSnapshot: v.label,
      skuSnapshot: v.sku,
      soldBy: v.soldBy,
      unitPricePaisa: sub.replacementUnitPricePaisa ?? v.pricePaisa,
      quantity: qty,
      estimatedWeightG: v.soldBy === "weight" ? estimatedGrams(v.netQty, v.unit, qty) : null,
      lineTotalPaisa: (sub.replacementUnitPricePaisa ?? v.pricePaisa) * qty,
      costPricePaisa: offer.costPricePaisa,
      fulfilmentStatus: "allocated",
      // A substitute is not substituted again: if it is missing too, it is dropped.
      substitutionPreference: "no_substitute",
    });
    await tx
      .update(orderItems)
      .set({ fulfilmentStatus: "substituted", needsCustomerApproval: false })
      .where(eq(orderItems.id, item.id));
  } else if (accept) {
    await tx
      .update(orderItems)
      .set({
        unitPricePaisa: sub.replacementUnitPricePaisa!,
        lineTotalPaisa: item.lineTotalPaisa + sub.priceDiffPaisa,
        fulfilmentStatus: "allocated",
        needsCustomerApproval: false,
      })
      .where(eq(orderItems.id, item.id));
  } else {
    // Declined or no answer: the item is dropped and the rest of the order continues.
    if (["allocated", "price_changed"].includes(item.fulfilmentStatus))
      await releaseLine(tx, item.storeOfferId, item.quantity, false);
    await tx
      .update(orderItems)
      .set({ fulfilmentStatus: "removed", needsCustomerApproval: false })
      .where(eq(orderItems.id, item.id));
  }
  await tx
    .update(productSubstitutions)
    .set({ status, decidedBy, decidedAt: now })
    .where(eq(productSubstitutions.id, sub.id));
  await recalcOrderTotals(tx, order.id);
  // Earliest deadline still open, or none.
  await tx
    .update(orders)
    .set({
      approvalExpiresAt: sql`(select min(ps.expires_at) from ${productSubstitutions} ps
        join ${orderItems} oi on oi.id = ps.order_item_id
        where oi.order_id = ${order.id} and ps.status = 'proposed')`,
    })
    .where(eq(orders.id, order.id));
  await tx.insert(outboxEvents).values({
    eventType: "order.substitution_decided",
    aggregateType: "order",
    aggregateId: order.id,
    payload: { orderId: order.id, substitutionId: sub.id, status },
  });
}

async function afterDecision(db: Database, orderId: string, now: Date) {
  const open = await db
    .select({ id: productSubstitutions.id })
    .from(productSubstitutions)
    .innerJoin(orderItems, eq(orderItems.id, productSubstitutions.orderItemId))
    .where(and(eq(orderItems.orderId, orderId), eq(productSubstitutions.status, "proposed")))
    .limit(1);
  if (open.length === 0) await tryAuto(db, orderId, "sourcing", "approvals_done", now);
  await maybeAvailabilityConfirmed(db, orderId, now);
}

/** The customer (own order) or ops (after a phone call, with a note) accept or decline. */
export async function decideSubstitution(
  db: Database,
  decider: Exclude<Decider, { kind: "system" }>,
  substitutionId: string,
  accept: boolean,
  now = new Date(),
) {
  const orderId = await db.transaction(async (tx) => {
    const [row] = await tx
      .select({ sub: productSubstitutions, item: orderItems, order: orders })
      .from(productSubstitutions)
      .innerJoin(orderItems, eq(orderItems.id, productSubstitutions.orderItemId))
      .innerJoin(orders, eq(orders.id, orderItems.orderId))
      .where(eq(productSubstitutions.id, substitutionId))
      .for("update");
    if (!row) throw new AppError("not_found", "Not found.");
    const { sub, item, order } = row;
    authorize(decider.principal, "substitution:decide", { ownerUserId: order.userId, zoneId: order.zoneId });
    if (sub.status !== "proposed") throw new AppError("conflict", "This was already decided.");
    if (sub.expiresAt && sub.expiresAt <= now)
      throw new AppError("conflict", "The time to decide has passed.");
    await applyDecision(tx, sub, item, order, accept, decider.principal.userId, now);
    await audit(
      tx,
      { principal: decider.principal, meta: decider.meta },
      accept ? "substitution.accepted" : "substitution.rejected",
      "product_substitution",
      sub.id,
      { orderId: order.id, by: decider.kind, ...(decider.kind === "staff" ? { note: decider.note } : {}) },
    );
    return order.id;
  });
  await afterDecision(db, orderId, now);
}

/** Worker job: proposals past their deadline expire and their lines are dropped. */
export async function expireSubstitutions(db: Database, now = new Date(), limit = 100): Promise<number> {
  const due = await db
    .select({ id: productSubstitutions.id })
    .from(productSubstitutions)
    .where(and(eq(productSubstitutions.status, "proposed"), lte(productSubstitutions.expiresAt, now)))
    .orderBy(asc(productSubstitutions.expiresAt))
    .limit(limit);
  let done = 0;
  for (const { id } of due) {
    const orderId = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ sub: productSubstitutions, item: orderItems, order: orders })
        .from(productSubstitutions)
        .innerJoin(orderItems, eq(orderItems.id, productSubstitutions.orderItemId))
        .innerJoin(orders, eq(orders.id, orderItems.orderId))
        .where(eq(productSubstitutions.id, id))
        .for("update");
      if (!row || row.sub.status !== "proposed") return null;
      await applyDecision(tx, row.sub, row.item, row.order, false, null, now, "expired");
      return row.order.id;
    });
    if (orderId) {
      done++;
      await afterDecision(db, orderId, now);
    }
  }
  return done;
}

// ---------- read ----------

/** A customer's view of the proposals on their order: names and prices, no store details. */
export async function listOrderSubstitutions(db: Database, userId: string, orderId: string) {
  const [order] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  if (!order) throw new AppError("not_found", "Order not found.");
  const rows = await db
    .select({
      id: productSubstitutions.id,
      orderItemId: productSubstitutions.orderItemId,
      originalName: orderItems.nameSnapshot,
      originalLabel: orderItems.variantLabelSnapshot,
      originalQuantity: orderItems.quantity,
      originalLineTotalPaisa: orderItems.lineTotalPaisa,
      replacementVariantId: productSubstitutions.replacementVariantId,
      replacementName: products.nameEn,
      replacementLabel: productVariants.label,
      replacementQuantity: productSubstitutions.replacementQuantity,
      replacementUnitPricePaisa: productSubstitutions.replacementUnitPricePaisa,
      priceDiffPaisa: productSubstitutions.priceDiffPaisa,
      requiresApproval: productSubstitutions.requiresApproval,
      status: productSubstitutions.status,
      expiresAt: productSubstitutions.expiresAt,
      decidedAt: productSubstitutions.decidedAt,
    })
    .from(productSubstitutions)
    .innerJoin(orderItems, eq(orderItems.id, productSubstitutions.orderItemId))
    .leftJoin(productVariants, eq(productVariants.id, productSubstitutions.replacementVariantId))
    .leftJoin(products, eq(products.id, productVariants.productId))
    .where(eq(orderItems.orderId, orderId))
    .orderBy(asc(productSubstitutions.createdAt), asc(productSubstitutions.id));
  return { items: rows };
}
