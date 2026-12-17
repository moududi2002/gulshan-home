import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { type Principal, requirePermission } from "../../auth/authorize";
import type { Database } from "../../db/client";
import { orders, serviceZones } from "../../db/schema";
import type { OpsOrderListQuery } from "./transition.schema";

/**
 * Operations order board. Agents see only their zones; managers see all.
 * No customer phone or address here (they need the `customer:pii` view, later).
 */
export async function listOpsOrders(db: Database, principal: Principal, q: OpsOrderListQuery) {
  const scope = requirePermission(principal, "order:read");
  const where: SQL[] = [];
  if (scope === "zone") {
    if (principal.zoneIds.length === 0) return { items: [], page: q.page, limit: q.limit, total: 0 };
    where.push(inArray(orders.zoneId, principal.zoneIds));
  } else if (scope !== "all") {
    return { items: [], page: q.page, limit: q.limit, total: 0 };
  }
  if (q.status) where.push(eq(orders.status, q.status));
  if (q.zone) where.push(eq(serviceZones.code, q.zone));
  const filter = and(...where);

  const [items, [{ total }]] = await Promise.all([
    db
      .select({
        id: orders.id,
        orderNo: orders.orderNo,
        status: orders.status,
        version: orders.version,
        zoneCode: serviceZones.code,
        deliveryType: orders.deliveryType,
        slotStartsAt: orders.slotStartsAt,
        slotEndsAt: orders.slotEndsAt,
        paymentMethod: orders.paymentMethod,
        grandTotalPaisa: orders.grandTotalPaisa,
        itemCount: sql<number>`(select count(*)::int from order_items i where i.order_id = ${orders.id})`,
        placedAt: orders.placedAt,
      })
      .from(orders)
      .innerJoin(serviceZones, eq(serviceZones.id, orders.zoneId))
      .where(filter)
      // Soonest delivery first; ASAP orders (no slot) by placement time.
      .orderBy(sql`coalesce(${orders.slotStartsAt}, ${orders.placedAt})`, asc(orders.id))
      .limit(q.limit)
      .offset((q.page - 1) * q.limit),
    db
      .select({ total: sql<number>`count(*)::int` })
      .from(orders)
      .innerJoin(serviceZones, eq(serviceZones.id, orders.zoneId))
      .where(filter),
  ]);
  return { items, page: q.page, limit: q.limit, total };
}
