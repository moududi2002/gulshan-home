import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  deliveryAssignments,
  deliveryPersonnel,
  orders,
  payments,
  refunds,
  riderEarnings,
  riderPayRules,
  serviceZones,
  users,
  zonePricingRules,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { expectPgError, openTestDb } from "../../db/test/helpers";
import { isAppError } from "../../http/errors";
import {
  cancelScheduledZonePricing,
  getRefundPolicyAt,
  getRiderPayRuleAt,
  getZonePricingAt,
  getZonePricingHistory,
  scheduleRiderPayRule,
  scheduleZonePricing,
  type Actor,
  type ZonePricingValues,
} from "./config.service";
import { approveRefund, priceOrder, recordRiderEarning, requestRefund } from "./finance.service";

const { db, pool } = openTestDb();
const FORBIDDEN = "42501";
const EXCLUSION = "23P01";

let admin: Actor;
let opsManager: Actor;
let zoneId: string;
let n = 0;
const phone = () => `+8801911${String(++n).padStart(6, "0")}`;
const minutes = (m: number) => new Date(Date.now() + m * 60_000);

async function code(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return isAppError(e) ? e.code : String(e);
  }
  return "no-error";
}

const LAUNCH: ZonePricingValues = {
  deliveryFeePaisa: 6_000,
  freeDeliveryMinSubtotalPaisa: 150_000,
  smallOrderBelowSubtotalPaisa: 50_000,
  smallOrderFeePaisa: 3_000,
  minOrderSubtotalPaisa: 0,
  codMaxOrderTotalPaisa: 500_000,
};

beforeAll(async () => {
  await seedReferenceData(db);
  const [a] = await db.insert(users).values({ phone: phone() }).returning();
  const [m] = await db.insert(users).values({ phone: phone() }).returning();
  admin = { userId: a.id, role: "super_admin" };
  opsManager = { userId: m.id, role: "ops_manager" };
  const [z] = await db.select().from(serviceZones).where(eq(serviceZones.code, "GULSHAN_1"));
  zoneId = z.id;
});
afterAll(async () => {
  await pool.end();
});

describe("seeded launch configuration", () => {
  it("matches the owner's decisions", async () => {
    const rule = await getZonePricingAt(db, zoneId);
    expect(rule).toMatchObject(LAUNCH);
    expect((await getRiderPayRuleAt(db, zoneId))?.basePerDeliveryPaisa).toBe(3_000);
    expect((await getRefundPolicyAt(db))?.approvalThresholdPaisa).toBe(100_000);
  });
});

describe("versioned configuration", () => {
  it("schedules a future change, keeps history, and prices by the time of the order", async () => {
    const before = await getZonePricingAt(db, zoneId);
    const from = minutes(60);
    const v2 = await scheduleZonePricing(
      db,
      admin,
      zoneId,
      { ...LAUNCH, deliveryFeePaisa: 7_000 },
      {
        effectiveFrom: from,
        reason: "Fuel price increase",
      },
    );
    expect(v2.supersedesId).toBe(before!.id);

    // Now: old fee. After the effective date: new fee.
    expect((await getZonePricingAt(db, zoneId))?.deliveryFeePaisa).toBe(6_000);
    expect((await getZonePricingAt(db, zoneId, minutes(61)))?.deliveryFeePaisa).toBe(7_000);

    const history = await getZonePricingHistory(db, zoneId);
    expect(history.map((h) => h.deliveryFeePaisa)).toEqual([7_000, 6_000]);
    expect(history[1].effectiveTo?.getTime()).toBe(from.getTime());

    const [log] = await db.select().from(auditLogs).where(eq(auditLogs.targetId, v2.id));
    expect(log.action).toBe("config.zone_pricing.scheduled");
    expect(log.before).toMatchObject({ deliveryFeePaisa: 6_000 });
    expect(log.after).toMatchObject({ deliveryFeePaisa: 7_000, reason: "Fuel price increase" });
    expect(log.actorUserId).toBe(admin.userId);

    // Cancel the scheduled change: the launch version is open-ended again.
    await cancelScheduledZonePricing(db, admin, v2.id, "Postponed");
    expect((await getZonePricingAt(db, zoneId, minutes(61)))?.deliveryFeePaisa).toBe(6_000);
  });

  it("refuses past effective dates, missing reasons and a second scheduled version", async () => {
    expect(
      await code(
        scheduleZonePricing(db, admin, zoneId, LAUNCH, { effectiveFrom: minutes(-10), reason: "x y z" }),
      ),
    ).toBe("bad_request");
    expect(await code(scheduleZonePricing(db, admin, zoneId, LAUNCH, { reason: " " }))).toBe("bad_request");
    const v = await scheduleZonePricing(db, admin, zoneId, LAUNCH, {
      effectiveFrom: minutes(120),
      reason: "Plan A",
    });
    expect(
      await code(
        scheduleZonePricing(db, admin, zoneId, LAUNCH, { effectiveFrom: minutes(90), reason: "Plan B" }),
      ),
    ).toBe("conflict");
    await cancelScheduledZonePricing(db, admin, v.id, "Undo");
  });

  it("never lets a version be edited, deleted, or overlap another", async () => {
    const current = (await getZonePricingAt(db, zoneId))!;
    await expectPgError(
      db.update(zonePricingRules).set({ deliveryFeePaisa: 1 }).where(eq(zonePricingRules.id, current.id)),
      FORBIDDEN,
    );
    await expectPgError(db.delete(zonePricingRules).where(eq(zonePricingRules.id, current.id)), FORBIDDEN);
    await expectPgError(
      db.insert(zonePricingRules).values({ ...LAUNCH, zoneId, effectiveFrom: minutes(-5), reason: "sneaky" }),
      EXCLUSION,
    );
  });

  it("applies the change immediately when no effective date is given", async () => {
    // A zone of its own, so live zones keep the launch prices for the other test files.
    const [z] = await db
      .insert(serviceZones)
      .values({ code: "PRICING_TEST", nameEn: "Pricing test", nameBn: "পরীক্ষা", isActive: false })
      .returning();
    await scheduleZonePricing(db, admin, z.id, LAUNCH, {
      reason: "Test zone launch",
      effectiveFrom: minutes(-0.5),
    });
    await scheduleZonePricing(
      db,
      admin,
      z.id,
      { ...LAUNCH, freeDeliveryMinSubtotalPaisa: 200_000 },
      { reason: "Banani test" },
    );
    expect((await getZonePricingAt(db, z.id))?.freeDeliveryMinSubtotalPaisa).toBe(200_000);
  });

  it("prefers a zone-specific rider rule over the all-zones rule", async () => {
    const [z] = await db.select().from(serviceZones).where(eq(serviceZones.code, "GULSHAN_2"));
    await scheduleRiderPayRule(
      db,
      admin,
      z.id,
      {
        basePerDeliveryPaisa: 3_500,
        distanceIncludedM: 0,
        distanceRatePerKmPaisa: 0,
        peakWindows: [],
        peakBonusPaisa: 0,
      },
      { reason: "Gulshan 2 traffic" },
    );
    expect((await getRiderPayRuleAt(db, z.id))?.basePerDeliveryPaisa).toBe(3_500);
    expect((await getRiderPayRuleAt(db, zoneId))?.basePerDeliveryPaisa).toBe(3_000);
  });
});

async function makeOrder(itemsSubtotalPaisa: number, paymentMethod: "cod" | "bkash" = "bkash") {
  const [u] = await db.insert(users).values({ phone: phone() }).returning();
  const priced = await priceOrder(db, zoneId, {
    itemsSubtotalPaisa,
    discountPaisa: 0,
    paymentMethod,
    codRoundToTaka: true,
  });
  const b = priced.result;
  const [o] = await db
    .insert(orders)
    .values({
      orderNo: `GH-FIN-${n}-${Date.now()}`,
      userId: u.id,
      zoneId,
      addressSnapshot: {
        recipientName: "A",
        recipientPhone: u.phone,
        zoneCode: "GULSHAN_1",
        road: "1",
        house: "2",
      },
      deliveryType: "asap",
      status: "delivered",
      paymentMethod,
      subtotalPaisa: b.itemsSubtotalPaisa,
      discountPaisa: b.discountPaisa,
      deliveryFeePaisa: b.deliveryFeePaisa,
      smallOrderFeePaisa: b.smallOrderFeePaisa,
      vatPaisa: b.vatPaisa,
      roundingPaisa: b.roundingPaisa,
      grandTotalPaisa: b.grandTotalPaisa,
      zonePricingRuleId: priced.zonePricingRuleId,
      pricingSnapshot: priced.snapshot,
      idempotencyKey: `fin-${n}-${Date.now()}`,
    })
    .returning();
  return o;
}

describe("order pricing snapshot", () => {
  it("is stored with the order and survives later configuration changes", async () => {
    const o = await makeOrder(40_000);
    expect(o.grandTotalPaisa).toBe(49_000); // ৳400 + ৳60 delivery + ৳30 small-order fee
    expect(o.pricingSnapshot.zonePricingRule.deliveryFeePaisa).toBe(6_000);

    await scheduleZonePricing(
      db,
      admin,
      zoneId,
      { ...LAUNCH, deliveryFeePaisa: 8_000 },
      { reason: "New fee now" },
    );
    const [again] = await db.select().from(orders).where(eq(orders.id, o.id));
    expect(again.deliveryFeePaisa).toBe(6_000);
    expect(again.pricingSnapshot.zonePricingRule.deliveryFeePaisa).toBe(6_000);

    await expectPgError(
      db
        .update(orders)
        .set({ pricingSnapshot: { ...again.pricingSnapshot, version: 1, computedAt: "x" } })
        .where(eq(orders.id, o.id)),
      FORBIDDEN,
    );
    // Status updates are still allowed.
    await db.update(orders).set({ status: "delivered" }).where(eq(orders.id, o.id));
    // Restore launch fee for the next tests.
    await scheduleZonePricing(db, admin, zoneId, LAUNCH, { reason: "Back to launch fee" });
  });
});

describe("rider earnings", () => {
  async function delivered(opts: { status?: "delivered" | "cancelled"; distanceM?: number } = {}) {
    const o = await makeOrder(200_000);
    const [r] = await db.insert(users).values({ phone: phone() }).returning();
    await db.insert(deliveryPersonnel).values({ userId: r.id });
    const status = opts.status ?? "delivered";
    const [a] = await db
      .insert(deliveryAssignments)
      .values({
        orderId: o.id,
        riderId: r.id,
        status,
        distanceM: opts.distanceM ?? 3_000,
        deliveredAt: status === "delivered" ? new Date() : null,
        proofType: status === "delivered" ? "otp" : null,
      })
      .returning();
    return a;
  }

  it("records ৳30 for a completed delivery, linked to the rule, only once", async () => {
    const a = await delivered();
    const e1 = await recordRiderEarning(db, a.id, { actor: opsManager });
    const e2 = await recordRiderEarning(db, a.id);
    expect(e1.id).toBe(e2.id);
    expect(e1.totalPaisa).toBe(3_000);
    const [rule] = await db.select().from(riderPayRules).where(eq(riderPayRules.id, e1.payRuleId));
    expect(rule.basePerDeliveryPaisa).toBe(3_000);
    expect(e1.breakdown).toMatchObject({ basePaisa: 3_000, payRuleId: rule.id });
  });

  it("pays nothing for cancelled deliveries, even if inserted directly", async () => {
    const a = await delivered({ status: "cancelled" });
    expect(await code(recordRiderEarning(db, a.id))).toBe("conflict");
    const [rule] = await db.select().from(riderPayRules).limit(1);
    await expectPgError(
      db.insert(riderEarnings).values({
        assignmentId: a.id,
        riderId: a.riderId,
        orderId: a.orderId,
        payRuleId: rule.id,
        basePaisa: 3_000,
        totalPaisa: 3_000,
        breakdown: {},
      }),
      "23514",
    );
  });

  it("does not allow editing earning amounts", async () => {
    const a = await delivered();
    const e = await recordRiderEarning(db, a.id);
    await expectPgError(
      db.update(riderEarnings).set({ basePaisa: 9_999, totalPaisa: 9_999 }).where(eq(riderEarnings.id, e.id)),
      FORBIDDEN,
    );
    await db
      .update(riderEarnings)
      .set({ status: "approved", approvedBy: opsManager.userId })
      .where(eq(riderEarnings.id, e.id));
    await expectPgError(db.delete(riderEarnings).where(eq(riderEarnings.id, e.id)), FORBIDDEN);
  });
});

describe("refund approval threshold", () => {
  async function paidPayment() {
    const o = await makeOrder(300_000);
    const [p] = await db
      .insert(payments)
      .values({
        orderId: o.id,
        provider: "bkash",
        amountPaisa: o.grandTotalPaisa,
        status: "succeeded",
        verifiedAt: new Date(),
        idempotencyKey: `pay-${o.id}`,
      })
      .returning();
    return p;
  }

  it("lets refunds up to ৳1,000 proceed without approval", async () => {
    const p = await paidPayment();
    const r = await requestRefund(
      db,
      { userId: opsManager.userId, role: "ops_agent" },
      {
        paymentId: p.id,
        amountPaisa: 100_000,
        reason: "Damaged item",
        idempotencyKey: `rf-small-${p.id}`,
      },
    );
    expect(r.requiresApproval).toBe(false);
    expect(r.approvalThresholdPaisa).toBe(100_000);
    await db.update(refunds).set({ status: "processing" }).where(eq(refunds.id, r.id));
  });

  it("requires a different approver above ৳1,000 and audits every step", async () => {
    const p = await paidPayment();
    const agent: Actor = { userId: admin.userId, role: "ops_agent" };
    const r = await requestRefund(db, agent, {
      paymentId: p.id,
      amountPaisa: 100_001,
      reason: "Missing items",
      idempotencyKey: `rf-big-${p.id}`,
    });
    expect(r.requiresApproval).toBe(true);
    // Cannot be processed before approval (database check).
    await expectPgError(
      db.update(refunds).set({ status: "processing" }).where(eq(refunds.id, r.id)),
      "23514",
    );
    // Same person cannot approve their own request.
    expect(await code(approveRefund(db, agent, r.id))).toBe("forbidden");
    const approved = await approveRefund(db, opsManager, r.id);
    expect(approved.approvedBy).toBe(opsManager.userId);
    await db.update(refunds).set({ status: "processing" }).where(eq(refunds.id, r.id));

    const logs = await db
      .select({ action: auditLogs.action })
      .from(auditLogs)
      .where(eq(auditLogs.targetId, r.id));
    expect(logs.map((l) => l.action).sort()).toEqual(["refund.approved", "refund.requested"]);
  });

  it("is idempotent per request key", async () => {
    const p = await paidPayment();
    const input = { paymentId: p.id, amountPaisa: 5_000, reason: "x", idempotencyKey: `rf-idem-${p.id}` };
    const a = await requestRefund(db, opsManager, input);
    const b = await requestRefund(db, opsManager, input);
    expect(a.id).toBe(b.id);
    expect(await db.$count(refunds, eq(refunds.paymentId, p.id))).toBe(1);
  });
});
