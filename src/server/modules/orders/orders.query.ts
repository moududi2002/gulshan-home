import { and, asc, desc, eq, lt, or, sql } from "drizzle-orm";
import type { Database } from "../../db/client";
import { notifications, orderItems, orders, orderStatusHistory, serviceZones } from "../../db/schema";
import { AppError } from "../../http/errors";

/**
 * The customer's own orders. Cost prices, store ids and internal notes are never returned.
 * Someone else's order answers 404, the same as a missing one.
 */

export async function listMyOrders(db: Database, userId: string, opts: { limit: number; before?: string }) {
  const conds = [eq(orders.userId, userId)];
  if (opts.before) {
    const [cursor] = await db
      .select({ placedAt: orders.placedAt, id: orders.id })
      .from(orders)
      .where(and(eq(orders.id, opts.before), eq(orders.userId, userId)));
    if (cursor) {
      conds.push(
        or(
          lt(orders.placedAt, cursor.placedAt),
          and(eq(orders.placedAt, cursor.placedAt), lt(orders.id, cursor.id)),
        )!,
      );
    }
  }
  const rows = await db
    .select({
      id: orders.id,
      orderNo: orders.orderNo,
      status: orders.status,
      placedAt: orders.placedAt,
      deliveryType: orders.deliveryType,
      slotStartsAt: orders.slotStartsAt,
      slotEndsAt: orders.slotEndsAt,
      grandTotalPaisa: orders.grandTotalPaisa,
      paymentMethod: orders.paymentMethod,
    })
    .from(orders)
    .where(and(...conds))
    .orderBy(desc(orders.placedAt), desc(orders.id))
    .limit(opts.limit + 1);
  const hasMore = rows.length > opts.limit;
  const items = rows.slice(0, opts.limit);
  return { items, nextCursor: hasMore ? items.at(-1)!.id : null };
}

export async function getMyOrder(db: Database, userId: string, orderId: string) {
  const [o] = await db
    .select({
      id: orders.id,
      orderNo: orders.orderNo,
      status: orders.status,
      zone: { code: serviceZones.code, nameEn: serviceZones.nameEn, nameBn: serviceZones.nameBn },
      address: orders.addressSnapshot,
      deliveryType: orders.deliveryType,
      slotStartsAt: orders.slotStartsAt,
      slotEndsAt: orders.slotEndsAt,
      paymentMethod: orders.paymentMethod,
      subtotalPaisa: orders.subtotalPaisa,
      discountPaisa: orders.discountPaisa,
      deliveryFeePaisa: orders.deliveryFeePaisa,
      smallOrderFeePaisa: orders.smallOrderFeePaisa,
      vatPaisa: orders.vatPaisa,
      roundingPaisa: orders.roundingPaisa,
      grandTotalPaisa: orders.grandTotalPaisa,
      customerNote: orders.customerNote,
      placedAt: orders.placedAt,
      deliveredAt: orders.deliveredAt,
      cancelledAt: orders.cancelledAt,
    })
    .from(orders)
    .innerJoin(serviceZones, eq(serviceZones.id, orders.zoneId))
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  if (!o) throw new AppError("not_found", "Order not found.");

  const [items, history] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        variantId: orderItems.variantId,
        name: orderItems.nameSnapshot,
        variantLabel: orderItems.variantLabelSnapshot,
        soldBy: orderItems.soldBy,
        unitPricePaisa: orderItems.unitPricePaisa,
        quantity: orderItems.quantity,
        lineTotalPaisa: orderItems.lineTotalPaisa,
        fulfilmentStatus: orderItems.fulfilmentStatus,
        substitutionPreference: orderItems.substitutionPreference,
        needsCustomerApproval: orderItems.needsCustomerApproval,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, o.id))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id)),
    db
      .select({ status: orderStatusHistory.toStatus, at: orderStatusHistory.createdAt })
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, o.id))
      .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
  ]);
  return { ...o, items, timeline: history };
}

/**
 * The 4-digit code the customer gives the rider, while a rider is on the way.
 * Only the latest attempt's code counts; none once the order is delivered or stopped.
 */
export async function getMyDeliveryCode(db: Database, userId: string, orderId: string, status: string) {
  if (!["delivery_assigned", "picked_up", "out_for_delivery"].includes(status)) return null;
  const [n] = await db
    .select({ payload: notifications.payload })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        eq(notifications.channel, "in_app"),
        eq(notifications.templateKey, "delivery_code"),
        sql`${notifications.payload}->>'orderId' = ${orderId}`,
      ),
    )
    .orderBy(desc(notifications.createdAt))
    .limit(1);
  const code = n?.payload.code;
  return typeof code === "string" ? code : null;
}
