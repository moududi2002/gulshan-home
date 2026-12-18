import { and, asc, eq, inArray, sql, type SQL } from "drizzle-orm";
import { authorize, can, inScope, type Principal, requirePermission } from "../../auth/authorize";
import { scopeFor } from "../../auth/permissions";
import type { Database } from "../../db/client";
import {
  deliveryAssignments,
  orderItems,
  orderStatusHistory,
  orders,
  payments,
  products,
  productSubstitutions,
  productVariants,
  serviceZones,
  sourcingRequests,
  stores,
  users,
} from "../../db/schema";
import { AppError } from "../../http/errors";
import { actorMayMove, TRANSITIONS } from "./order-state";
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

/**
 * One order for the operations screen: lines with their store, sourcing, substitutions,
 * rider assignments and the moves ops may make next. Customer contact details only with
 * `customer:read_pii` in scope. Out-of-scope orders answer 404.
 */
export async function getOpsOrder(db: Database, principal: Principal, orderId: string) {
  const [o] = await db
    .select({
      order: orders,
      zone: { id: serviceZones.id, code: serviceZones.code, nameEn: serviceZones.nameEn },
    })
    .from(orders)
    .innerJoin(serviceZones, eq(serviceZones.id, orders.zoneId))
    .where(eq(orders.id, orderId));
  if (!o) throw new AppError("not_found", "Not found.");
  authorize(principal, "order:read", { zoneId: o.zone.id });

  const piiScope = scopeFor(principal.roles, "customer:read_pii");
  const showPii = !!piiScope && inScope(principal, piiScope, { zoneId: o.zone.id });

  const [lines, requests, subs, assignments, timeline, paymentRows] = await Promise.all([
    db
      .select({
        id: orderItems.id,
        name: orderItems.nameSnapshot,
        variantLabel: orderItems.variantLabelSnapshot,
        soldBy: orderItems.soldBy,
        quantity: orderItems.quantity,
        unitPricePaisa: orderItems.unitPricePaisa,
        lineTotalPaisa: orderItems.lineTotalPaisa,
        fulfilmentStatus: orderItems.fulfilmentStatus,
        substitutionPreference: orderItems.substitutionPreference,
        estimatedWeightG: orderItems.estimatedWeightG,
        finalWeightG: orderItems.finalWeightG,
        storeName: stores.name,
      })
      .from(orderItems)
      .leftJoin(sourcingRequests, eq(sourcingRequests.id, orderItems.sourcingRequestId))
      .leftJoin(stores, eq(stores.id, sourcingRequests.storeId))
      .where(eq(orderItems.orderId, o.order.id))
      .orderBy(asc(orderItems.createdAt), asc(orderItems.id)),
    db
      .select({
        id: sourcingRequests.id,
        storeName: stores.name,
        status: sourcingRequests.status,
        bagCount: sourcingRequests.bagCount,
        slaDueAt: sourcingRequests.slaDueAt,
      })
      .from(sourcingRequests)
      .innerJoin(stores, eq(stores.id, sourcingRequests.storeId))
      .where(eq(sourcingRequests.orderId, o.order.id))
      .orderBy(asc(sourcingRequests.createdAt)),
    db
      .select({
        id: productSubstitutions.id,
        orderItemId: productSubstitutions.orderItemId,
        replacementName: products.nameEn,
        replacementLabel: productVariants.label,
        replacementQuantity: productSubstitutions.replacementQuantity,
        replacementUnitPricePaisa: productSubstitutions.replacementUnitPricePaisa,
        priceDiffPaisa: productSubstitutions.priceDiffPaisa,
        requiresApproval: productSubstitutions.requiresApproval,
        status: productSubstitutions.status,
        expiresAt: productSubstitutions.expiresAt,
      })
      .from(productSubstitutions)
      .innerJoin(orderItems, eq(orderItems.id, productSubstitutions.orderItemId))
      .leftJoin(productVariants, eq(productVariants.id, productSubstitutions.replacementVariantId))
      .leftJoin(products, eq(products.id, productVariants.productId))
      .where(eq(orderItems.orderId, o.order.id))
      .orderBy(asc(productSubstitutions.createdAt)),
    db
      .select({
        id: deliveryAssignments.id,
        riderName: users.name,
        status: deliveryAssignments.status,
        attemptNo: deliveryAssignments.attemptNo,
        assignedAt: deliveryAssignments.assignedAt,
        failureNote: deliveryAssignments.failureNote,
      })
      .from(deliveryAssignments)
      .innerJoin(users, eq(users.id, deliveryAssignments.riderId))
      .where(eq(deliveryAssignments.orderId, o.order.id))
      .orderBy(asc(deliveryAssignments.assignedAt)),
    db
      .select({
        status: orderStatusHistory.toStatus,
        at: orderStatusHistory.createdAt,
        reason: orderStatusHistory.reason,
      })
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, o.order.id))
      .orderBy(asc(orderStatusHistory.createdAt), asc(orderStatusHistory.id)),
    db
      .select({
        id: payments.id,
        provider: payments.provider,
        status: payments.status,
        amountPaisa: payments.amountPaisa,
        trxId: payments.providerTrxId,
        verifiedAt: payments.verifiedAt,
        failureReason: payments.failureReason,
      })
      .from(payments)
      .where(eq(payments.orderId, o.order.id))
      .orderBy(asc(payments.createdAt)),
  ]);
  const captured = paymentRows.find((p) =>
    ["succeeded", "partially_refunded", "refunded"].includes(p.status),
  );

  const status = o.order.status;
  const canMove = can(principal, "order:transition:ops");
  // Rider assignment has its own action; cancelling needs a reason, so the screen asks for one.
  const nextMoves = canMove
    ? TRANSITIONS[status].filter((to) => to !== "delivery_assigned" && actorMayMove("ops", status, to))
    : [];
  const a = o.order.addressSnapshot;

  return {
    id: o.order.id,
    orderNo: o.order.orderNo,
    status,
    version: o.order.version,
    zone: o.zone,
    deliveryType: o.order.deliveryType,
    slotStartsAt: o.order.slotStartsAt,
    slotEndsAt: o.order.slotEndsAt,
    paymentMethod: o.order.paymentMethod,
    subtotalPaisa: o.order.subtotalPaisa,
    discountPaisa: o.order.discountPaisa,
    deliveryFeePaisa: o.order.deliveryFeePaisa,
    smallOrderFeePaisa: o.order.smallOrderFeePaisa,
    grandTotalPaisa: o.order.grandTotalPaisa,
    customerNote: o.order.customerNote,
    placedAt: o.order.placedAt,
    customer: showPii
      ? {
          name: a.recipientName,
          phone: a.recipientPhone,
          address: [a.house, a.road, a.flat && `Flat ${a.flat}`, a.floor && `Floor ${a.floor}`, a.landmark]
            .filter(Boolean)
            .join(", "),
          note: a.deliveryNote ?? null,
        }
      : null,
    lines: lines.map((l) => ({ ...l, substitutions: subs.filter((s) => s.orderItemId === l.id) })),
    sourcing: requests,
    assignments,
    timeline,
    payments: paymentRows,
    /** Money actually received online (prepaid orders); refunds come out of this. */
    paidOnlinePaisa: captured && captured.provider !== "cod" ? captured.amountPaisa : 0,
    nextMoves,
    can: {
      assignRider: can(principal, "delivery:assign") && status === "packed",
      pickLines:
        can(principal, "order_line:pick") && ["sourcing", "awaiting_customer_approval"].includes(status),
      decideSubstitutions: can(principal, "substitution:decide"),
      createRefund: can(principal, "refund:create"),
      cancel: can(principal, "order:cancel"),
    },
  };
}
