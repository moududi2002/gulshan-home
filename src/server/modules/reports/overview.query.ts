import { and, eq, gte, inArray, isNull, notInArray, sql } from "drizzle-orm";
import { type Principal, requirePermission } from "../../auth/authorize";
import type { Database } from "../../db/client";
import {
  deliveryAssignments,
  orders,
  products,
  refunds,
  roles,
  storeOffers,
  userRoles,
} from "../../db/schema";
import { dhakaDayStart } from "../zones/slots";

const FINISHED = ["delivered", "cancelled", "refunded", "payment_failed", "returned"] as const;

/** Low stock = this many or fewer units free to sell at a store. */
export const LOW_STOCK_UNITS = 5;

/**
 * Headline numbers for the admin overview, all counted live from the database
 * ("today" is the Dhaka calendar day). Admin and ops managers only (`report:read`, all scope).
 */
export async function getAdminOverview(db: Database, principal: Principal, now = new Date()) {
  const scope = requirePermission(principal, "report:read");
  if (scope !== "all") throw new Error("Overview needs report:read on all zones");
  const today = dhakaDayStart(now);
  const count = sql<number>`count(*)::int`;

  const [[t], [open], [active], [customers], [catalog], [low], [refundsWaiting]] = await Promise.all([
    db
      .select({
        orders: count,
        deliveredPaisa: sql<number>`coalesce(sum(${orders.grandTotalPaisa}) filter (where ${orders.status} = 'delivered'), 0)::bigint`,
        delivered: sql<number>`(count(*) filter (where ${orders.status} = 'delivered'))::int`,
        cancelled: sql<number>`(count(*) filter (where ${orders.status} = 'cancelled'))::int`,
      })
      .from(orders)
      .where(gte(orders.placedAt, today)),
    db
      .select({ n: count })
      .from(orders)
      .where(notInArray(orders.status, [...FINISHED, "refund_pending"])),
    db
      .select({ n: count })
      .from(deliveryAssignments)
      .where(inArray(deliveryAssignments.status, ["assigned", "accepted", "picked_up", "out_for_delivery"])),
    db
      .select({ n: count })
      .from(userRoles)
      .innerJoin(roles, eq(roles.id, userRoles.roleId))
      .where(eq(roles.key, "customer")),
    db
      .select({ n: count })
      .from(products)
      .where(and(eq(products.isActive, true), isNull(products.deletedAt))),
    db
      .select({ n: count })
      .from(storeOffers)
      .where(
        and(
          eq(storeOffers.isActive, true),
          sql`${storeOffers.stockQty} - ${storeOffers.reservedQty} <= ${LOW_STOCK_UNITS}`,
        ),
      ),
    db
      .select({ n: count })
      .from(refunds)
      .where(and(eq(refunds.status, "requested"), eq(refunds.requiresApproval, true))),
  ]);

  return {
    today: {
      orders: t.orders,
      delivered: t.delivered,
      cancelled: t.cancelled,
      deliveredPaisa: Number(t.deliveredPaisa),
    },
    openOrders: open.n,
    activeDeliveries: active.n,
    customers: customers.n,
    activeProducts: catalog.n,
    lowStockOffers: low.n,
    refundsAwaitingApproval: refundsWaiting.n,
  };
}
