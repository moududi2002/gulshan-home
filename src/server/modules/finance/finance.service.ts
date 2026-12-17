import { and, eq } from "drizzle-orm";
import type { Database, DbOrTx } from "../../db/client";
import type { PricingSnapshot } from "../../db/schema/orders";
import { deliveryAssignments, orders, payments, refunds, riderEarnings } from "../../db/schema";
import { writeAudit } from "../../audit/audit";
import { AppError } from "../../http/errors";
import type { Actor } from "./config.service";
import { getRefundPolicyAt, getRiderPayRuleAt, getZonePricingAt } from "./config.service";
import {
  buildPricingSnapshot,
  computeOrderPricing,
  type OrderPricingInput,
  type ZonePricing,
} from "./pricing";
import { refundNeedsApproval } from "./refund-policy";
import { computeRiderEarning } from "./rider-earnings";

/**
 * Prices an order with the zone pricing version in force at `at` and returns the
 * breakdown plus the immutable snapshot to store on the order. Checkout calls this
 * inside its transaction and saves `zonePricingRuleId` + `snapshot` with the order.
 */
export async function priceOrder(
  db: DbOrTx,
  zoneId: string,
  input: OrderPricingInput,
  coupon: PricingSnapshot["coupon"] = null,
  at = new Date(),
) {
  const rule = await getZonePricingAt(db, zoneId, at);
  if (!rule) throw new AppError("service_unavailable", "Delivery pricing is not configured for this area.");
  const values: ZonePricing = {
    id: rule.id,
    deliveryFeePaisa: rule.deliveryFeePaisa,
    freeDeliveryMinSubtotalPaisa: rule.freeDeliveryMinSubtotalPaisa,
    smallOrderBelowSubtotalPaisa: rule.smallOrderBelowSubtotalPaisa,
    smallOrderFeePaisa: rule.smallOrderFeePaisa,
    minOrderSubtotalPaisa: rule.minOrderSubtotalPaisa,
    codMaxOrderTotalPaisa: rule.codMaxOrderTotalPaisa,
  };
  const result = computeOrderPricing(values, input);
  return { zonePricingRuleId: rule.id, result, snapshot: buildPricingSnapshot(values, result, coupon, at) };
}

/**
 * Records the rider's pay for a delivered assignment with the pay rule in force at delivery
 * time. Idempotent: a second call returns the existing record. Cancelled or failed
 * assignments get nothing (the database refuses them too).
 */
export async function recordRiderEarning(
  db: Database,
  assignmentId: string,
  opts: { bonusPaisa?: number; actor?: Actor } = {},
) {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(riderEarnings)
      .where(eq(riderEarnings.assignmentId, assignmentId));
    if (existing) return existing;

    const [a] = await tx
      .select({
        id: deliveryAssignments.id,
        status: deliveryAssignments.status,
        riderId: deliveryAssignments.riderId,
        orderId: deliveryAssignments.orderId,
        deliveredAt: deliveryAssignments.deliveredAt,
        distanceM: deliveryAssignments.distanceM,
        zoneId: orders.zoneId,
      })
      .from(deliveryAssignments)
      .innerJoin(orders, eq(orders.id, deliveryAssignments.orderId))
      .where(eq(deliveryAssignments.id, assignmentId))
      .for("update", { of: deliveryAssignments });
    if (!a) throw new AppError("not_found", "Delivery assignment not found.");
    if (a.status !== "delivered" || !a.deliveredAt) {
      throw new AppError("conflict", "Earnings are only recorded for completed deliveries.");
    }

    const rule = await getRiderPayRuleAt(tx, a.zoneId, a.deliveredAt);
    if (!rule) throw new AppError("service_unavailable", "Rider pay is not configured.");
    const b = computeRiderEarning(rule, {
      distanceM: a.distanceM,
      deliveredAt: a.deliveredAt,
      bonusPaisa: opts.bonusPaisa,
    });

    const [row] = await tx
      .insert(riderEarnings)
      .values({
        assignmentId: a.id,
        riderId: a.riderId,
        orderId: a.orderId,
        payRuleId: rule.id,
        distanceM: a.distanceM,
        basePaisa: b.basePaisa,
        distancePaisa: b.distancePaisa,
        peakPaisa: b.peakPaisa,
        bonusPaisa: b.bonusPaisa,
        totalPaisa: b.totalPaisa,
        breakdown: { ...b, rule: { ...rule } },
      })
      .returning();

    if (opts.actor) {
      await writeAudit(tx, {
        action: "rider_earning.recorded",
        actorUserId: opts.actor.userId,
        actorRole: opts.actor.role,
        targetType: "rider_earning",
        targetId: row.id,
        after: { totalPaisa: row.totalPaisa, payRuleId: rule.id },
      });
    }
    return row;
  });
}

/**
 * Opens a refund request against a captured payment. The refund policy in force decides
 * whether ops_manager approval is required; the version and threshold are stored on the
 * refund. Role checks (refund:create, refund:approve) are enforced by the API layer.
 */
export async function requestRefund(
  db: Database,
  actor: Actor,
  input: { paymentId: string; amountPaisa: number; reason: string; idempotencyKey: string },
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [dupe] = await tx.select().from(refunds).where(eq(refunds.idempotencyKey, input.idempotencyKey));
    if (dupe) return dupe;

    const [p] = await tx.select().from(payments).where(eq(payments.id, input.paymentId));
    if (!p) throw new AppError("not_found", "Payment not found.");
    const policy = await getRefundPolicyAt(tx, now);
    if (!policy) throw new AppError("service_unavailable", "Refund policy is not configured.");
    const requiresApproval = refundNeedsApproval(input.amountPaisa, policy.approvalThresholdPaisa);

    const [row] = await tx
      .insert(refunds)
      .values({
        paymentId: p.id,
        orderId: p.orderId,
        amountPaisa: input.amountPaisa,
        reason: input.reason,
        idempotencyKey: input.idempotencyKey,
        refundPolicyId: policy.id,
        approvalThresholdPaisa: policy.approvalThresholdPaisa,
        requiresApproval,
        requestedBy: actor.userId,
      })
      .returning();
    await writeAudit(tx, {
      action: "refund.requested",
      actorUserId: actor.userId,
      actorRole: actor.role,
      targetType: "refund",
      targetId: row.id,
      after: {
        amountPaisa: row.amountPaisa,
        requiresApproval,
        thresholdPaisa: policy.approvalThresholdPaisa,
      },
    });
    return row;
  });
}

/** Approves a refund that needs approval. The approver must differ from the requester. */
export async function approveRefund(db: Database, actor: Actor, refundId: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const [r] = await tx.select().from(refunds).where(eq(refunds.id, refundId)).for("update");
    if (!r) throw new AppError("not_found", "Refund not found.");
    if (r.status !== "requested") throw new AppError("conflict", "Only requested refunds can be approved.");
    if (r.requestedBy === actor.userId) {
      throw new AppError("forbidden", "A refund must be approved by someone other than the requester.");
    }
    const [row] = await tx
      .update(refunds)
      .set({ status: "approved", approvedBy: actor.userId, approvedAt: now })
      .where(and(eq(refunds.id, refundId), eq(refunds.status, "requested")))
      .returning();
    await writeAudit(tx, {
      action: "refund.approved",
      actorUserId: actor.userId,
      actorRole: actor.role,
      targetType: "refund",
      targetId: row.id,
      before: { status: r.status },
      after: { status: row.status, amountPaisa: row.amountPaisa },
    });
    return row;
  });
}
