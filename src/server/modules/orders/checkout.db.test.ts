import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as checkoutPost } from "@/app/api/v1/checkout/route";
import { GET as myOrderGet } from "@/app/api/v1/me/orders/[id]/route";
import { GET as myOrdersGet } from "@/app/api/v1/me/orders/route";
import { SESSION_COOKIE } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  auditLogs,
  cartItems,
  carts,
  categories,
  deliverySlots,
  orderItems,
  orders,
  orderStatusHistory,
  outboxEvents,
  payments,
  products,
  productVariants,
  roles,
  serviceZones,
  sourcingRequests,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { isAppError } from "../../http/errors";
import { setCartItem } from "../cart/cart.service";
import { getSlots } from "../zones/zones.service";
import { placeOrder } from "./checkout.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.4.0.1", userAgent: "vitest", requestId: "t" };

let rice: string; // ৳140, store A only
let oil: string; // ৳190, store B only
let ghee: string; // ৳3,000, store A
let storeA: string;
let storeB: string;
let banani: string;

async function customer() {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, "customer"));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface: "shop", ip: null, userAgent: null });
  const [a] = await db
    .insert(addresses)
    .values({
      userId: u.id,
      zoneId: banani,
      recipientName: "Karim",
      recipientPhone: "+8801712345678",
      road: "Road 11",
      house: "H 5",
      isDefault: true,
    })
    .returning();
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}`, addressId: a.id };
}

const post = (cookie: string, body: unknown, origin = ORIGIN) =>
  new Request(`${ORIGIN}/api/v1/checkout`, {
    method: "POST",
    headers: { "content-type": "application/json", origin, cookie },
    body: JSON.stringify(body),
  });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;
const params = <P>(p: P) => ({ params: Promise.resolve(p) });

async function firstOpenSlot() {
  const slots = await getSlots(db, "BANANI");
  return slots.find((s) => s.available)!.id;
}

const offerOf = async (variantId: string, storeId: string) =>
  (
    await db
      .select()
      .from(storeOffers)
      .where(and(eq(storeOffers.variantId, variantId), eq(storeOffers.storeId, storeId)))
  )[0];

beforeAll(async () => {
  await seedReferenceData(db);
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "kitchen-essentials"));
  const [p] = await db
    .insert(products)
    .values({
      categoryId: cat.id,
      slug: "checkout-test-basics",
      nameEn: "Kitchen Basics",
      nameBn: "রান্নার পণ্য",
    })
    .returning();
  const vs = await db
    .insert(productVariants)
    .values([
      { productId: p.id, sku: "CK-RICE", label: "1 kg rice", netQty: 1, unit: "kg", pricePaisa: 14_000 },
      { productId: p.id, sku: "CK-OIL", label: "1 l oil", netQty: 1, unit: "l", pricePaisa: 19_000 },
      { productId: p.id, sku: "CK-GHEE", label: "Ghee 1 kg", netQty: 1, unit: "kg", pricePaisa: 300_000 },
    ])
    .returning();
  [rice, oil, ghee] = vs.map((v) => v.id);
  [{ id: banani }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const ss = await db
    .insert(stores)
    .values([
      { zoneId: banani, slug: "ck-store-a", name: "Store A", addressText: "Road 1", status: "active" },
      { zoneId: banani, slug: "ck-store-b", name: "Store B", addressText: "Road 2", status: "active" },
    ])
    .returning();
  [storeA, storeB] = ss.map((s) => s.id);
  await db.insert(storeOffers).values([
    { storeId: storeA, variantId: rice, costPricePaisa: 12_000, stockQty: 10 },
    { storeId: storeB, variantId: oil, costPricePaisa: 16_000, stockQty: 10 },
    { storeId: storeA, variantId: ghee, costPricePaisa: 250_000, stockQty: 10 },
  ]);
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("checkout", () => {
  let c: Awaited<ReturnType<typeof customer>>;
  beforeEach(async () => {
    c = await customer();
  });

  it("places a COD order atomically: order, lines, stores, stock, slot, payment, history, outbox", async () => {
    await setCartItem(db, { userId: c.userId }, { variantId: rice, quantity: 2 });
    const slotId = await firstOpenSlot();
    const [slotBefore] = await db.select().from(deliverySlots).where(eq(deliverySlots.id, slotId));
    const reservedBefore = (await offerOf(rice, storeA)).reservedQty;

    const body = {
      addressId: c.addressId,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa: 37_000, // ৳280 + ৳60 delivery + ৳30 small-order fee
      idempotencyKey: randomUUID(),
    };
    const res = await checkoutPost(post(c.cookie, body));
    expect(res.status).toBe(201);
    const { order } = await read(res);
    expect(order).toMatchObject({ status: "placed", grandTotalPaisa: 37_000, paymentMethod: "cod" });
    expect(order.orderNo).toMatch(/^GH-\d{6}-\d{4}$/);

    const [row] = await db.select().from(orders).where(eq(orders.id, order.id));
    expect(row).toMatchObject({
      subtotalPaisa: 28_000,
      deliveryFeePaisa: 6_000,
      smallOrderFeePaisa: 3_000,
      roundingPaisa: 0,
    });
    expect(row.pricingSnapshot.zonePricingRule.id).toBe(row.zonePricingRuleId);
    expect(row.addressSnapshot).toMatchObject({ recipientName: "Karim", zoneCode: "BANANI" });
    expect(row.slotStartsAt?.getTime()).toBe(slotBefore.startsAt.getTime());

    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      storeId: storeA,
      quantity: 2,
      unitPricePaisa: 14_000,
      lineTotalPaisa: 28_000,
      costPricePaisa: 12_000,
      fulfilmentStatus: "allocated",
      nameSnapshot: "Kitchen Basics",
    });
    expect(await db.$count(sourcingRequests, eq(sourcingRequests.orderId, order.id))).toBe(1);
    expect((await offerOf(rice, storeA)).reservedQty).toBe(reservedBefore + 2);
    const [slotAfter] = await db.select().from(deliverySlots).where(eq(deliverySlots.id, slotId));
    expect(slotAfter.booked).toBe(slotBefore.booked + 1);
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, order.id));
    expect(pay).toMatchObject({ provider: "cod", status: "pending", amountPaisa: 37_000 });
    expect(await db.$count(orderStatusHistory, eq(orderStatusHistory.orderId, order.id))).toBe(1);
    expect(await db.$count(outboxEvents, eq(outboxEvents.aggregateId, order.id))).toBe(1);
    expect(
      await db.$count(auditLogs, and(eq(auditLogs.targetId, order.id), eq(auditLogs.action, "order.placed"))),
    ).toBe(1);
    const [cart] = await db.select().from(carts).where(eq(carts.userId, c.userId));
    expect(await db.$count(cartItems, eq(cartItems.cartId, cart.id))).toBe(0);

    // Same idempotency key again: same order, nothing booked twice.
    const replay = await checkoutPost(post(c.cookie, body));
    expect(replay.status).toBe(200);
    expect((await read(replay)).order.id).toBe(order.id);
    const [slotAgain] = await db.select().from(deliverySlots).where(eq(deliverySlots.id, slotId));
    expect(slotAgain.booked).toBe(slotAfter.booked);

    // The customer sees it; another customer does not; cost prices never leak.
    const detail = await myOrderGet(
      new Request(`${ORIGIN}/x`, { headers: { cookie: c.cookie } }),
      params({ id: order.id }),
    );
    const text = await detail.clone().text();
    expect((await read(detail)).order.items[0].quantity).toBe(2);
    expect(text).not.toMatch(/cost|12000|Store A/);
    const other = await customer();
    expect(
      (
        await myOrderGet(
          new Request(`${ORIGIN}/x`, { headers: { cookie: other.cookie } }),
          params({ id: order.id }),
        )
      ).status,
    ).toBe(404);
    const list = await read(
      await myOrdersGet(new Request(`${ORIGIN}/api/v1/me/orders`, { headers: { cookie: c.cookie } })),
    );
    expect(list.items.map((o: { id: string }) => o.id)).toEqual([order.id]);
  });

  it("refuses when the total changed, and creates nothing", async () => {
    await setCartItem(db, { userId: c.userId }, { variantId: rice, quantity: 1 });
    const slotId = await firstOpenSlot();
    const [slotBefore] = await db.select().from(deliverySlots).where(eq(deliverySlots.id, slotId));
    const reserved = (await offerOf(rice, storeA)).reservedQty;
    const res = await checkoutPost(
      post(c.cookie, {
        addressId: c.addressId,
        deliveryType: "scheduled",
        slotId,
        paymentMethod: "cod",
        expectedTotalPaisa: 10_000,
        idempotencyKey: randomUUID(),
      }),
    );
    expect(res.status).toBe(409);
    const { error } = await read(res);
    expect(error.details).toMatchObject({ reason: "total_changed", grandTotalPaisa: 23_000 });
    expect(await db.$count(orders, eq(orders.userId, c.userId))).toBe(0);
    expect((await db.select().from(deliverySlots).where(eq(deliverySlots.id, slotId)))[0].booked).toBe(
      slotBefore.booked,
    );
    expect((await offerOf(rice, storeA)).reservedQty).toBe(reserved);
  });

  it("splits lines across stores when needed", async () => {
    await setCartItem(db, { userId: c.userId }, { variantId: rice, quantity: 1 });
    await setCartItem(db, { userId: c.userId }, { variantId: oil, quantity: 1 });
    const res = await placeOrder(
      db,
      c.userId,
      {
        addressId: c.addressId,
        deliveryType: "scheduled",
        slotId: await firstOpenSlot(),
        paymentMethod: "cod",
        expectedTotalPaisa: 14_000 + 19_000 + 6_000 + 3_000,
        idempotencyKey: randomUUID(),
      },
      meta,
    );
    const reqs = await db.select().from(sourcingRequests).where(eq(sourcingRequests.orderId, res.order.id));
    expect(reqs.map((r) => r.storeId).sort()).toEqual([storeA, storeB].sort());
  });

  it("reports out-of-stock, full slots, COD limits and unavailable payment methods", async () => {
    const base = {
      addressId: c.addressId,
      deliveryType: "scheduled" as const,
      paymentMethod: "cod" as const,
    };
    const attempt = async (over: Record<string, unknown>) => {
      try {
        await placeOrder(
          db,
          c.userId,
          {
            ...base,
            slotId: await firstOpenSlot(),
            expectedTotalPaisa: 0,
            idempotencyKey: randomUUID(),
            ...over,
          },
          meta,
        );
        return "ok";
      } catch (e) {
        return isAppError(e) ? `${e.code}:${(e.details?.reason as string) ?? e.message}` : String(e);
      }
    };

    expect(await attempt({})).toBe("bad_request:Your cart is empty.");

    await setCartItem(db, { userId: c.userId }, { variantId: oil, quantity: 11 }); // store B has 10
    expect(await attempt({})).toBe("conflict:out_of_stock");

    await setCartItem(db, { userId: c.userId }, { variantId: oil, quantity: 0 });
    await setCartItem(db, { userId: c.userId }, { variantId: ghee, quantity: 2 }); // ৳6,000 > ৳5,000 COD limit
    expect(await attempt({})).toBe("bad_request:cod_limit_exceeded");
    // PayStation is switched on in settings but has no credentials here: not taken.
    expect(await attempt({ paymentMethod: "paystation" })).toMatch(
      /^service_unavailable:Online payment is not available/,
    );
    expect(await attempt({ paymentMethod: "bkash" })).toBe("bad_request:This payment method is not offered.");
    expect(await attempt({ paymentMethod: "nagad" })).toBe("bad_request:This payment method is not offered.");

    await setCartItem(db, { userId: c.userId }, { variantId: ghee, quantity: 0 });
    await setCartItem(db, { userId: c.userId }, { variantId: rice, quantity: 1 });
    const slotId = await firstOpenSlot();
    await db.update(deliverySlots).set({ booked: 12 }).where(eq(deliverySlots.id, slotId));
    expect(await attempt({ slotId, expectedTotalPaisa: 23_000 })).toBe("conflict:slot_full");
    await db.update(deliverySlots).set({ booked: 0 }).where(eq(deliverySlots.id, slotId));

    const stranger = await customer();
    expect(await attempt({ addressId: stranger.addressId })).toBe("not_found:Address not found.");
  });

  it("allows ASAP only during opening hours", async () => {
    await setCartItem(db, { userId: c.userId }, { variantId: rice, quantity: 1 });
    const asap = (now: Date) =>
      placeOrder(
        db,
        c.userId,
        {
          addressId: c.addressId,
          deliveryType: "asap",
          paymentMethod: "cod",
          expectedTotalPaisa: 23_000,
          idempotencyKey: randomUUID(),
        },
        meta,
        now,
      );
    const tomorrowDhaka = new Date(Date.now() + 86_400_000);
    const at = (hhUtc: number) =>
      new Date(
        Date.UTC(
          tomorrowDhaka.getUTCFullYear(),
          tomorrowDhaka.getUTCMonth(),
          tomorrowDhaka.getUTCDate(),
          hhUtc,
        ),
      );
    await expect(asap(at(16))).rejects.toThrow(/opening hours/); // 22:00 Dhaka
    const res = await asap(at(6)); // 12:00 Dhaka
    expect(res.order.status).toBe("placed");
    const [o] = await db.select().from(orders).where(eq(orders.id, res.order.id));
    expect(o.slotId).toBeNull();
  });

  it("creates one order when the same request arrives twice at once", async () => {
    await setCartItem(db, { userId: c.userId }, { variantId: rice, quantity: 1 });
    const input = {
      addressId: c.addressId,
      deliveryType: "scheduled" as const,
      slotId: await firstOpenSlot(),
      paymentMethod: "cod" as const,
      expectedTotalPaisa: 23_000,
      idempotencyKey: randomUUID(),
    };
    const [a, b] = await Promise.all([
      placeOrder(db, c.userId, input, meta),
      placeOrder(db, c.userId, input, meta),
    ]);
    expect(a.order.id).toBe(b.order.id);
    expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(await db.$count(orders, eq(orders.userId, c.userId))).toBe(1);
  });

  it("needs a signed-in customer and a same-origin request", async () => {
    const body = {
      addressId: c.addressId,
      deliveryType: "asap",
      paymentMethod: "cod",
      expectedTotalPaisa: 0,
      idempotencyKey: randomUUID(),
    };
    expect((await checkoutPost(post("", body))).status).toBe(401);
    expect((await checkoutPost(post(c.cookie, body, "https://evil.example"))).status).toBe(403);
    expect((await checkoutPost(post(c.cookie, { ...body, slotId: randomUUID() }))).status).toBe(400);
  });
});
