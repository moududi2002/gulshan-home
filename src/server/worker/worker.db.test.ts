import { randomUUID } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { closeDb } from "../db/client";
import {
  addresses,
  carts,
  categories,
  notifications,
  orders,
  outboxEvents,
  products,
  productVariants,
  serviceZones,
  storeOffers,
  stores,
  users,
} from "../db/schema";
import { seedReferenceData } from "../db/seed/seed";
import { openTestDb, testPhone } from "../db/test/helpers";
import { setCartItem } from "../modules/cart/cart.service";
import { placeOrder } from "../modules/orders/checkout.service";
import { getSlots } from "../modules/zones/zones.service";
import { runHousekeeping, runTick } from "./jobs";
import { claimBatch, dispatchOutbox, MAX_ATTEMPTS } from "./outbox";
import { HANDLERS } from "./handlers";

const { db, pool } = openTestDb();

beforeAll(async () => {
  await seedReferenceData(db);
  // Start from a clean queue: earlier files leave events behind.
  await db.update(outboxEvents).set({ status: "done" });
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

const event = (eventType: string, payload: Record<string, unknown>) =>
  db
    .insert(outboxEvents)
    .values({ eventType, aggregateType: "order", aggregateId: String(payload.orderId ?? "x"), payload })
    .returning()
    .then((r) => r[0]);
/** A real COD order (2 × ৳100 in Banani) to hang notifications on. */
async function anOrder() {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [banani] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [a] = await db
    .insert(addresses)
    .values({
      userId: u.id,
      zoneId: banani.id,
      recipientName: "R",
      recipientPhone: "+8801712345678",
      road: "R",
      house: "H",
    })
    .returning();
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "bakery"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: `worker-bun-${u.id}`, nameEn: "Bun", nameBn: "বান" })
    .returning();
  const [v] = await db
    .insert(productVariants)
    .values({ productId: p.id, sku: `WK-${u.id}`, label: "1 pc", netQty: 1, unit: "pc", pricePaisa: 10_000 })
    .returning();
  const [s] = await db
    .insert(stores)
    .values({
      zoneId: banani.id,
      slug: `wk-${u.id}`,
      name: "Bakery",
      addressText: "Road 1",
      status: "active",
    })
    .returning();
  await db
    .insert(storeOffers)
    .values({ storeId: s.id, variantId: v.id, costPricePaisa: 8_000, stockQty: 10 });
  await setCartItem(db, { userId: u.id }, { variantId: v.id, quantity: 2 });
  const slotId = (await getSlots(db, "BANANI")).find((x) => x.available)!.id;
  // ৳200 + ৳60 delivery + ৳30 small-order fee.
  const { order } = await placeOrder(
    db,
    u.id,
    {
      addressId: a.id,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa: 29_000,
      idempotencyKey: randomUUID(),
    },
    { ip: null, userAgent: null, requestId: "worker-test" },
  );
  return (await db.select().from(orders).where(eq(orders.id, order.id)))[0];
}

const row = async (id: string) => (await db.select().from(outboxEvents).where(eq(outboxEvents.id, id)))[0];

describe("outbox worker", () => {
  it("delivers each event once, even with two workers claiming together", async () => {
    const evs = await Promise.all([1, 2, 3].map((i) => event("test.noop", { i })));
    const now = new Date(Date.now() + 1_000);
    const [a, b] = await Promise.all([claimBatch(db, now, 2), claimBatch(db, now, 2)]);
    const ids = [...a, ...b].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.sort()).toEqual(evs.map((e) => e.id).sort());
  });

  it("writes one in-app notification per event for the order's customer", async () => {
    const o = await anOrder();
    const ev = await event("order.status_changed", {
      orderId: o.id,
      from: "placed",
      to: "confirmed",
      actor: "staff",
    });
    const internal = await event("order.status_changed", {
      orderId: o.id,
      from: "confirmed",
      to: "sourcing",
      actor: "system",
    });
    await dispatchOutbox(db, new Date(Date.now() + 1_000));
    // Retrying the same event cannot double the message.
    await HANDLERS["order.status_changed"](db, ev, new Date());
    const sent = await db
      .select()
      .from(notifications)
      .where(eq(notifications.dedupeKey, `in_app:${ev.id}`));
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      userId: o.userId,
      channel: "in_app",
      templateKey: "order_status",
      status: "sent",
    });
    expect(sent[0].payload).toMatchObject({ status: "confirmed", orderNo: o.orderNo });
    expect(await db.$count(notifications, eq(notifications.dedupeKey, `in_app:${internal.id}`))).toBe(0);
    expect((await row(ev.id)).status).toBe("done");
  });

  it("retries a failing event with backoff and parks it after the last attempt", async () => {
    HANDLERS["test.boom"] = async () => {
      throw new Error("provider down");
    };
    try {
      const ev = await event("test.boom", {});
      const t0 = new Date(Date.now() + 1_000);
      expect(await dispatchOutbox(db, t0)).toMatchObject({ retried: 1 });
      let r = await row(ev.id);
      expect(r).toMatchObject({ status: "pending", attempts: 1, lastError: "provider down" });
      expect(r.availableAt.getTime()).toBe(t0.getTime() + 30_000);
      expect(await dispatchOutbox(db, t0)).toMatchObject({ retried: 0, done: 0 }); // not due yet
      await db
        .update(outboxEvents)
        .set({ attempts: MAX_ATTEMPTS - 1, availableAt: t0 })
        .where(eq(outboxEvents.id, ev.id));
      expect(await dispatchOutbox(db, t0)).toMatchObject({ failed: 1 });
      r = await row(ev.id);
      expect(r.status).toBe("failed");
    } finally {
      delete HANDLERS["test.boom"];
    }
  });

  it("releases events left in processing by a crashed worker", async () => {
    const ev = await event("test.noop", {});
    await db
      .update(outboxEvents)
      .set({ status: "processing", lockedAt: new Date(Date.now() - 10 * 60_000) })
      .where(eq(outboxEvents.id, ev.id));
    const tick = await runTick(db, new Date(Date.now() + 1_000));
    expect(tick.releasedStuck).toBeGreaterThanOrEqual(1);
    expect((await row(ev.id)).status).toBe("done");
  });

  it("prunes expired guest carts", async () => {
    const [old] = await db
      .insert(carts)
      .values({ guestTokenHash: `h-${testPhone()}`, expiresAt: new Date(Date.now() - 1_000) })
      .returning();
    await runHousekeeping(db);
    expect(await db.$count(carts, inArray(carts.id, [old.id]))).toBe(0);
  });
});
