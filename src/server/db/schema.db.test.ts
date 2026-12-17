import { eq, inArray, isNull, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  auditLogs,
  categories,
  coupons,
  deliveryAssignments,
  deliveryPersonnel,
  deliverySlots,
  orderStatusHistory,
  orders,
  payments,
  productVariants,
  products,
  refundPolicies,
  refunds,
  roles,
  serviceZones,
  storeOffers,
  stores,
  systemSettings,
  users,
  zonePricingRules,
} from "./schema";
import { seedReferenceData } from "./seed/seed";
import { CATEGORY_SEED, ROLE_SEED, ZONE_SEED } from "./seed/reference-data";
import { expectPgError, openTestDb, testPhone } from "./test/helpers";

const CHECK = "23514";
const UNIQUE = "23505";
const FORBIDDEN = "42501";

const { db, pool } = openTestDb();

afterAll(async () => {
  await pool.end();
});

async function zoneId(code = "GULSHAN_2") {
  const [z] = await db.select().from(serviceZones).where(eq(serviceZones.code, code));
  return z.id;
}

async function makeUser() {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  return u;
}

async function pricingFor(zone: string) {
  const [rule] = await db.select().from(zonePricingRules).where(eq(zonePricingRules.zoneId, zone));
  return {
    zonePricingRuleId: rule.id,
    pricingSnapshot: {
      version: 1,
      computedAt: new Date().toISOString(),
      zonePricingRule: { ...rule },
      breakdown: {},
    } as never,
  };
}

async function refundFields(amountPaisa: number) {
  const [policy] = await db.select().from(refundPolicies);
  return {
    refundPolicyId: policy.id,
    approvalThresholdPaisa: policy.approvalThresholdPaisa,
    requiresApproval: amountPaisa > policy.approvalThresholdPaisa,
  };
}

let orderSeq = 0;
async function makeOrder(overrides: Partial<typeof orders.$inferInsert> = {}) {
  const user = await makeUser();
  orderSeq += 1;
  const zone = await zoneId();
  const pricing = await pricingFor(zone);
  const [o] = await db
    .insert(orders)
    .values({
      orderNo: `GH-TEST-${Date.now()}-${orderSeq}`,
      userId: user.id,
      zoneId: zone,
      ...pricing,
      addressSnapshot: {
        recipientName: "A",
        recipientPhone: user.phone,
        zoneCode: "GULSHAN_2",
        road: "90",
        house: "12",
      },
      deliveryType: "asap",
      status: "placed",
      paymentMethod: "bkash",
      subtotalPaisa: 100_000,
      deliveryFeePaisa: 5_000,
      grandTotalPaisa: 105_000,
      idempotencyKey: `idem-${Date.now()}-${orderSeq}`,
      ...overrides,
    })
    .returning();
  return o;
}

describe("reference seed", () => {
  beforeAll(async () => {
    await seedReferenceData(db);
  });

  it("creates roles, launch zones, categories and settings", async () => {
    expect(await db.$count(roles)).toBe(ROLE_SEED.length);
    // Seeded codes only: other test files may add their own zones first.
    const codes = ZONE_SEED.map((z) => z.code);
    expect(await db.$count(serviceZones, inArray(serviceZones.code, codes))).toBe(ZONE_SEED.length);
    // Root categories only: other test files may add sub-categories first.
    expect(await db.$count(categories, isNull(categories.parentId))).toBe(CATEGORY_SEED.length);
    const [hours] = await db.select().from(systemSettings).where(eq(systemSettings.key, "operating_hours"));
    expect(hours.value).toMatchObject({ open: "08:00", close: "22:00", timezone: "Asia/Dhaka" });
  });

  it("is idempotent and never overwrites admin changes", async () => {
    await db.update(serviceZones).set({ nameEn: "Banani (edited)" }).where(eq(serviceZones.code, "BANANI"));
    const second = await seedReferenceData(db);
    expect(second).toEqual({
      roles: 0,
      zones: 0,
      categories: 0,
      settings: 0,
      zonePricing: 0,
      riderPay: 0,
      refundPolicy: 0,
    });
    const [banani] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
    expect(banani.nameEn).toBe("Banani (edited)");
  });

  it("adds new setting fields to existing rows but keeps edited values", async () => {
    // An older database: delivery_modes without the newer fields, and an admin edit.
    await db
      .update(systemSettings)
      .set({
        value: { scheduledSlotMinutes: 30, slotCutoffMinutes: 45, asapEnabled: true, asapTargetMinutes: 45 },
      })
      .where(eq(systemSettings.key, "delivery_modes"));
    await seedReferenceData(db);
    const [row] = await db.select().from(systemSettings).where(eq(systemSettings.key, "delivery_modes"));
    expect(row.value).toMatchObject({
      scheduledSlotMinutes: 30,
      slotCapacityPerZone: 12,
      bookingDaysAhead: 3,
    });
    await db
      .update(systemSettings)
      .set({ value: { ...(row.value as object), scheduledSlotMinutes: 60 } })
      .where(eq(systemSettings.key, "delivery_modes"));
  });
});

describe("identity constraints", () => {
  it("accepts only Bangladeshi E.164 mobile numbers", async () => {
    await expectPgError(db.insert(users).values({ phone: "01712345678" }), CHECK);
    await expectPgError(db.insert(users).values({ phone: "+8801212345678" }), CHECK);
    const u = await makeUser();
    expect(u.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps phone numbers unique", async () => {
    const u = await makeUser();
    await expectPgError(db.insert(users).values({ phone: u.phone }), UNIQUE);
  });
});

describe("service zones", () => {
  it("finds the zone containing a map point with the native polygon type", async () => {
    // A rough square around a point; coordinates are (lng, lat).
    await db
      .update(serviceZones)
      .set({ boundary: "((90.40,23.78),(90.42,23.78),(90.42,23.80),(90.40,23.80))" })
      .where(eq(serviceZones.code, "GULSHAN_2"));
    const inside = await db.execute<{ code: string }>(
      sql`select code from service_zones where boundary @> point(90.41, 23.79)`,
    );
    const outside = await db.execute<{ code: string }>(
      sql`select code from service_zones where boundary @> point(90.50, 23.70)`,
    );
    expect(inside.rows.map((r) => r.code)).toEqual(["GULSHAN_2"]);
    expect(outside.rows).toHaveLength(0);
  });

  it("never overbooks a delivery slot", async () => {
    const start = new Date("2027-01-10T04:00:00Z");
    const [slot] = await db
      .insert(deliverySlots)
      .values({
        zoneId: await zoneId(),
        startsAt: start,
        endsAt: new Date(start.getTime() + 3_600_000),
        capacity: 1,
      })
      .returning();
    await db
      .update(deliverySlots)
      .set({ booked: sql`${deliverySlots.booked} + 1` })
      .where(eq(deliverySlots.id, slot.id));
    await expectPgError(
      db
        .update(deliverySlots)
        .set({ booked: sql`${deliverySlots.booked} + 1` })
        .where(eq(deliverySlots.id, slot.id)),
      CHECK,
    );
  });
});

describe("catalog and stock", () => {
  it("derives category depth from the parent and stops at depth 3", async () => {
    const [root] = await db.select().from(categories).where(eq(categories.slug, "fruits-vegetables"));
    const [l2] = await db
      .insert(categories)
      .values({ parentId: root.id, slug: "fresh-fruits", nameEn: "Fresh Fruits", nameBn: "তাজা ফল" })
      .returning();
    const [l3] = await db
      .insert(categories)
      .values({ parentId: l2.id, slug: "citrus", nameEn: "Citrus", nameBn: "লেবু জাতীয়" })
      .returning();
    expect([root.depth, l2.depth, l3.depth]).toEqual([1, 2, 3]);
    await expectPgError(
      db.insert(categories).values({ parentId: l3.id, slug: "too-deep", nameEn: "x", nameBn: "x" }),
      CHECK,
    );
  });

  it("keeps 0 <= reserved <= stock on store offers", async () => {
    const [cat] = await db.select().from(categories).where(eq(categories.slug, "rice-lentils-essentials"));
    const [product] = await db
      .insert(products)
      .values({ categoryId: cat.id, slug: "miniket-rice", nameEn: "Miniket Rice", nameBn: "মিনিকেট চাল" })
      .returning();
    const [variant] = await db
      .insert(productVariants)
      .values({
        productId: product.id,
        sku: "RICE-MINIKET-5KG",
        label: "5 kg",
        netQty: 5,
        unit: "kg",
        pricePaisa: 42_500,
      })
      .returning();
    const [store] = await db
      .insert(stores)
      .values({ zoneId: await zoneId(), slug: "test-store", name: "Test Store", addressText: "Road 90" })
      .returning();
    const [offer] = await db
      .insert(storeOffers)
      .values({ storeId: store.id, variantId: variant.id, costPricePaisa: 39_000, stockQty: 2 })
      .returning();

    await db.update(storeOffers).set({ reservedQty: 2 }).where(eq(storeOffers.id, offer.id));
    await expectPgError(
      db.update(storeOffers).set({ reservedQty: 3 }).where(eq(storeOffers.id, offer.id)),
      CHECK,
    );
    await expectPgError(
      db.update(storeOffers).set({ stockQty: 1 }).where(eq(storeOffers.id, offer.id)),
      CHECK,
    );
    await expectPgError(
      db.insert(storeOffers).values({ storeId: store.id, variantId: variant.id, costPricePaisa: 1 }),
      UNIQUE,
    );
  });

  it("rejects a compare-at price that is not above the selling price", async () => {
    const [p] = await db.select().from(products).where(eq(products.slug, "miniket-rice"));
    await expectPgError(
      db.insert(productVariants).values({
        productId: p.id,
        sku: "RICE-BAD",
        label: "1 kg",
        netQty: 1,
        unit: "kg",
        pricePaisa: 10_000,
        compareAtPaisa: 10_000,
      }),
      CHECK,
    );
  });

  it("treats coupon codes as case-insensitive unique", async () => {
    const window = { startsAt: new Date("2027-01-01"), endsAt: new Date("2027-02-01") };
    await db.insert(coupons).values({ code: "WELCOME100", type: "flat", amountPaisa: 10_000, ...window });
    await expectPgError(
      db.insert(coupons).values({ code: "welcome100", type: "flat", amountPaisa: 5_000, ...window }),
      UNIQUE,
    );
    await expectPgError(
      db.insert(coupons).values({ code: "BADPCT", type: "percent", amountPaisa: 100, ...window }),
      CHECK,
    );
  });
});

describe("orders and money", () => {
  it("requires order totals to add up", async () => {
    await expectPgError(makeOrder({ grandTotalPaisa: 104_999 }), CHECK);
    const ok = await makeOrder();
    expect(ok.grandTotalPaisa).toBe(105_000);
  });

  it("rejects a scheduled order without a slot window", async () => {
    await expectPgError(makeOrder({ deliveryType: "scheduled" }), CHECK);
  });

  it("blocks deleting orders and editing status history", async () => {
    const o = await makeOrder();
    await expectPgError(db.delete(orders).where(eq(orders.id, o.id)), FORBIDDEN);
    const [h] = await db
      .insert(orderStatusHistory)
      .values({ orderId: o.id, toStatus: "placed", actorRole: "system" })
      .returning();
    await expectPgError(
      db.update(orderStatusHistory).set({ reason: "edited" }).where(eq(orderStatusHistory.id, h.id)),
      FORBIDDEN,
    );
    await expectPgError(db.delete(orderStatusHistory).where(eq(orderStatusHistory.id, h.id)), FORBIDDEN);
  });

  it("keeps the audit log append-only", async () => {
    const [log] = await db
      .insert(auditLogs)
      .values({ action: "test.action", actorRole: "system" })
      .returning();
    await expectPgError(db.update(auditLogs).set({ action: "x" }).where(eq(auditLogs.id, log.id)), FORBIDDEN);
    await expectPgError(db.delete(auditLogs).where(eq(auditLogs.id, log.id)), FORBIDDEN);
    await expectPgError(db.execute(sql`truncate audit_logs`), FORBIDDEN);
  });

  it("does not let a payment be marked succeeded without verification", async () => {
    const o = await makeOrder();
    await expectPgError(
      db.insert(payments).values({
        orderId: o.id,
        provider: "bkash",
        amountPaisa: 105_000,
        status: "succeeded",
        idempotencyKey: `pay-unverified-${o.id}`,
      }),
      CHECK,
    );
  });

  it("caps refunds at the captured amount and only refunds captured payments", async () => {
    const o = await makeOrder();
    const [pending] = await db
      .insert(payments)
      .values({
        orderId: o.id,
        provider: "bkash",
        amountPaisa: 105_000,
        status: "pending",
        idempotencyKey: `p1-${o.id}`,
      })
      .returning();
    await expectPgError(
      db.insert(refunds).values({
        paymentId: pending.id,
        orderId: o.id,
        amountPaisa: 1_000,
        reason: "x",
        ...(await refundFields(1_000)),
        idempotencyKey: `r0-${o.id}`,
      }),
      CHECK,
    );

    const [paid] = await db
      .insert(payments)
      .values({
        orderId: o.id,
        provider: "bkash",
        amountPaisa: 105_000,
        status: "succeeded",
        verifiedAt: new Date(),
        idempotencyKey: `p2-${o.id}`,
      })
      .returning();
    await db.insert(refunds).values({
      paymentId: paid.id,
      orderId: o.id,
      amountPaisa: 60_000,
      reason: "item missing",
      ...(await refundFields(60_000)),
      idempotencyKey: `r1-${o.id}`,
    });
    // A failed refund does not count toward the limit.
    await db.insert(refunds).values({
      paymentId: paid.id,
      orderId: o.id,
      amountPaisa: 45_000,
      reason: "x",
      status: "failed",
      ...(await refundFields(45_000)),
      idempotencyKey: `r2-${o.id}`,
    });
    await db.insert(refunds).values({
      paymentId: paid.id,
      orderId: o.id,
      amountPaisa: 45_000,
      reason: "rest",
      ...(await refundFields(45_000)),
      idempotencyKey: `r3-${o.id}`,
    });
    await expectPgError(
      db.insert(refunds).values({
        paymentId: paid.id,
        orderId: o.id,
        amountPaisa: 1,
        reason: "over",
        ...(await refundFields(1)),
        idempotencyKey: `r4-${o.id}`,
      }),
      CHECK,
    );

    const other = await makeOrder();
    await expectPgError(
      db.insert(refunds).values({
        paymentId: paid.id,
        orderId: other.id,
        amountPaisa: 1,
        reason: "wrong order",
        ...(await refundFields(1)),
        idempotencyKey: `r5-${o.id}`,
      }),
      CHECK,
    );
  });

  it("allows only one active delivery assignment per order", async () => {
    const o = await makeOrder();
    const rider = await makeUser();
    await db.insert(deliveryPersonnel).values({ userId: rider.id });
    await db.insert(deliveryAssignments).values({ orderId: o.id, riderId: rider.id, attemptNo: 1 });
    await expectPgError(
      db.insert(deliveryAssignments).values({ orderId: o.id, riderId: rider.id, attemptNo: 2 }),
      UNIQUE,
    );
    await expectPgError(
      db.update(deliveryAssignments).set({ status: "failed" }).where(eq(deliveryAssignments.orderId, o.id)),
      CHECK,
    );
    await db
      .update(deliveryAssignments)
      .set({ status: "failed", failureReason: "customer_unreachable" })
      .where(eq(deliveryAssignments.orderId, o.id));
    await db.insert(deliveryAssignments).values({ orderId: o.id, riderId: rider.id, attemptNo: 2 });
  });
});
