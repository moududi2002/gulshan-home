import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import type { DbOrTx } from "../../db/client";
import { orderItems, orders, outboxEvents, payments } from "../../db/schema";
import { repriceAfterFulfilment } from "../finance/pricing";
import { getSetting } from "../settings/settings.service";

/**
 * Recomputes an order's amounts after its lines changed, with the pricing rule frozen at
 * checkout and the `fulfilment_pricing` setting. The checkout snapshot itself never changes.
 * Emits `order.total_changed` when the grand total moves, and keeps a pending COD amount in step.
 */
export async function recalcOrderTotals(tx: DbOrTx, orderId: string) {
  const [order] = await tx.select().from(orders).where(eq(orders.id, orderId));
  const [{ subtotal }] = await tx
    .select({ subtotal: sql<number>`coalesce(sum(${orderItems.lineTotalPaisa}), 0)::bigint` })
    .from(orderItems)
    .where(
      and(
        eq(orderItems.orderId, orderId),
        notInArray(orderItems.fulfilmentStatus, ["removed", "not_found", "substituted"]),
      ),
    );
  const [{ codRoundToTaka }, { feeAdjustment }] = await Promise.all([
    getSetting(tx, "payments"),
    getSetting(tx, "fulfilment_pricing"),
  ]);
  const next = repriceAfterFulfilment(
    order.pricingSnapshot.zonePricingRule,
    order.pricingSnapshot.breakdown,
    {
      itemsSubtotalPaisa: Number(subtotal),
      paymentMethod: order.paymentMethod,
      codRoundToTaka,
      feeAdjustment,
      freeDeliveryCoupon: order.pricingSnapshot.coupon?.type === "free_delivery",
    },
  );
  if (next.grandTotalPaisa === order.grandTotalPaisa && next.itemsSubtotalPaisa === order.subtotalPaisa) {
    return order;
  }
  const [updated] = await tx
    .update(orders)
    .set({
      subtotalPaisa: next.itemsSubtotalPaisa,
      discountPaisa: next.discountPaisa,
      deliveryFeePaisa: next.deliveryFeePaisa,
      smallOrderFeePaisa: next.smallOrderFeePaisa,
      vatPaisa: next.vatPaisa,
      roundingPaisa: next.roundingPaisa,
      grandTotalPaisa: next.grandTotalPaisa,
    })
    .where(eq(orders.id, orderId))
    .returning();
  if (updated.grandTotalPaisa !== order.grandTotalPaisa) {
    if (updated.grandTotalPaisa > 0) {
      await tx
        .update(payments)
        .set({ amountPaisa: updated.grandTotalPaisa })
        .where(
          and(
            eq(payments.orderId, orderId),
            eq(payments.provider, "cod"),
            inArray(payments.status, ["pending"]),
          ),
        );
    }
    await tx.insert(outboxEvents).values({
      eventType: "order.total_changed",
      aggregateType: "order",
      aggregateId: orderId,
      payload: {
        orderId,
        orderNo: order.orderNo,
        fromPaisa: order.grandTotalPaisa,
        toPaisa: updated.grandTotalPaisa,
      },
    });
  }
  return updated;
}
