import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PATCH as couponPatch } from "@/app/api/v1/admin/coupons/[id]/route";
import { GET as couponsGet, POST as couponsPost } from "@/app/api/v1/admin/coupons/route";
import { POST as checkPost } from "@/app/api/v1/me/coupons/check/route";
import { POST as cancelPost } from "@/app/api/v1/me/orders/[id]/cancel/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  auditLogs,
  categories,
  couponRedemptions,
  orders,
  products,
  productVariants,
  roles,
  serviceZones,
  sessions,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { setCartItem, setCartZone } from "../cart/cart.service";
import { placeOrder } from "../orders/checkout.service";
import { getSlots } from "../zones/zones.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.8.0.1", userAgent: "vitest", requestId: "t" };

let banani: string;
let variant: string;
let admin: { userId: string; cookie: string };

async function user(role: string, surface: Surface, mfa = false) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (mfa) await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}` };
}

async function customer() {
  const c = await user("customer", "shop");
  const [a] = await db
    .insert(addresses)
    .values({
      userId: c.userId,
      zoneId: banani,
      recipientName: "R",
      recipientPhone: "+8801712345678",
      road: "R",
      house: "H",
    })
    .returning();
  return { ...c, addressId: a.id };
}

/** 4 × ৳200 = ৳800 in Banani: delivery ৳60, no small-order fee → ৳860 before any coupon. */
async function order(
  c: Awaited<ReturnType<typeof customer>>,
  expectedTotalPaisa: number,
  couponCode?: string,
) {
  await setCartItem(db, { userId: c.userId }, { variantId: variant, quantity: 4 });
  const slotId = (await getSlots(db, "BANANI")).find((s) => s.available)!.id;
  return placeOrder(
    db,
    c.userId,
    {
      addressId: c.addressId,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa,
      idempotencyKey: randomUUID(),
      couponCode,
    },
    meta,
  );
}

const send = (method: string, cookie: string, body: unknown) =>
  new Request(`${ORIGIN}/x`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;
const window = () => ({
  startsAt: new Date(Date.now() - 60_000).toISOString(),
  endsAt: new Date(Date.now() + 86_400_000).toISOString(),
});
async function coupon(body: Record<string, unknown>) {
  const res = await couponsPost(send("POST", admin.cookie, { ...window(), ...body }));
  expect(res.status).toBe(201);
  return (await read(res)).coupon;
}
const reasonOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return "ok";
  } catch (e) {
    return (e as { details?: { reason?: string } }).details?.reason ?? String(e);
  }
};

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: banani }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "snacks-beverages"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "coupon-test-juice", nameEn: "Juice", nameBn: "জুস" })
    .returning();
  const [v] = await db
    .insert(productVariants)
    .values({ productId: p.id, sku: "CP-JUICE", label: "1 l", netQty: 1, unit: "l", pricePaisa: 20_000 })
    .returning();
  variant = v.id;
  const [s] = await db
    .insert(stores)
    .values({ zoneId: banani, slug: "cp-shop", name: "Shop", addressText: "Road 2", status: "active" })
    .returning();
  await db
    .insert(storeOffers)
    .values({ storeId: s.id, variantId: variant, costPricePaisa: 15_000, stockQty: 1000 });
  admin = await user("admin", "admin", true);
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("coupons", () => {
  it("lets admins create, list and pause coupons, with an audit trail", async () => {
    const c = await coupon({ code: "save10", type: "percent", percentBps: 1_000, maxDiscountPaisa: 5_000 });
    expect(c).toMatchObject({ code: "SAVE10", type: "percent", percentBps: 1_000, amountPaisa: null });
    expect(
      (
        await couponsPost(
          send("POST", admin.cookie, { ...window(), code: "Save10", type: "flat", amountPaisa: 100 }),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await couponsPost(
          send("POST", admin.cookie, { ...window(), code: "BAD", type: "percent", percentBps: 20_000 }),
        )
      ).status,
    ).toBe(400);
    const ops = await user("ops_manager", "ops", true);
    expect((await couponsGet(new Request(`${ORIGIN}/x`, { headers: { cookie: ops.cookie } }))).status).toBe(
      401,
    );

    const list = await read(
      await couponsGet(new Request(`${ORIGIN}/x?q=save`, { headers: { cookie: admin.cookie } })),
    );
    expect(list.items.find((i: { id: string }) => i.id === c.id)).toMatchObject({ used: 0, zones: [] });
    const res = await couponPatch(send("PATCH", admin.cookie, { isActive: false }), params(c.id));
    expect((await read(res)).coupon.isActive).toBe(false);
    expect(await db.$count(auditLogs, eq(auditLogs.targetId, c.id))).toBe(2);
  });

  it("takes the discount at checkout, counts the use and gives it back on cancel", async () => {
    await coupon({ code: "FLAT100", type: "flat", amountPaisa: 10_000, minOrderPaisa: 50_000 });
    const c = await customer();
    await setCartZone(db, { userId: c.userId }, "BANANI");
    await setCartItem(db, { userId: c.userId }, { variantId: variant, quantity: 4 });
    const preview = await read(await checkPost(send("POST", c.cookie, { code: "flat100" })));
    expect(preview).toMatchObject({ discountPaisa: 10_000, freeDelivery: false });

    // ৳800 − ৳100 + ৳60 = ৳760.
    expect(await reasonOf(order(c, 86_000, "FLAT100"))).toBe("total_changed");
    const { order: o } = await order(c, 76_000, "FLAT100");
    const [row] = await db.select().from(orders).where(eq(orders.id, o.id));
    expect(row).toMatchObject({ discountPaisa: 10_000, grandTotalPaisa: 76_000 });
    expect(row.pricingSnapshot.coupon).toMatchObject({
      code: "FLAT100",
      type: "flat",
      discountPaisa: 10_000,
    });
    expect(await reasonOf(order(c, 76_000, "FLAT100"))).toBe("coupon_used_up");

    expect(
      (await cancelPost(send("POST", c.cookie, { reason: "Changed my mind" }), params(o.id))).status,
    ).toBe(200);
    const [red] = await db.select().from(couponRedemptions).where(eq(couponRedemptions.orderId, o.id));
    expect(red.voidedAt).not.toBeNull();
    expect((await order(c, 76_000, "FLAT100")).order.grandTotalPaisa).toBe(76_000);
  });

  it("waives delivery with a free-delivery coupon and enforces its rules", async () => {
    await coupon({ code: "FREESHIP", type: "free_delivery", firstOrderOnly: true });
    await coupon({ code: "G1ONLY", type: "flat", amountPaisa: 5_000, zones: ["GULSHAN_1"] });
    await coupon({ code: "BIGBASKET", type: "flat", amountPaisa: 5_000, minOrderPaisa: 200_000 });
    const c = await customer();
    expect(await reasonOf(order(c, 80_000, "NOPE"))).toBe("coupon_invalid");
    expect(await reasonOf(order(c, 80_000, "G1ONLY"))).toBe("coupon_zone");
    expect(await reasonOf(order(c, 80_000, "BIGBASKET"))).toBe("coupon_min_order");
    const { order: o } = await order(c, 80_000, "FREESHIP");
    const [row] = await db.select().from(orders).where(eq(orders.id, o.id));
    expect(row).toMatchObject({ deliveryFeePaisa: 0, discountPaisa: 0, grandTotalPaisa: 80_000 });
    const [red] = await db.select().from(couponRedemptions).where(eq(couponRedemptions.orderId, o.id));
    expect(red.discountPaisa).toBe(6_000);
    // Not the first order any more.
    const again = await customer();
    await order(again, 86_000);
    expect(await reasonOf(order(again, 80_000, "FREESHIP"))).toBe("coupon_first_order");
  });
});
