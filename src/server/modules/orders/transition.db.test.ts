import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as cancelPost } from "@/app/api/v1/me/orders/[id]/cancel/route";
import { POST as transitionPost } from "@/app/api/v1/ops/orders/[id]/transition/route";
import { GET as opsOrdersGet } from "@/app/api/v1/ops/orders/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  auditLogs,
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
  sessions,
  sourcingRequests,
  staffZones,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { setCartItem } from "../cart/cart.service";
import { getSlots } from "../zones/zones.service";
import { placeOrder } from "./checkout.service";
import { expireUnpaidOrders } from "./transition.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.5.0.1", userAgent: "vitest", requestId: "t" };

let banani: string;
let gulshan1: string;
let variant: string;
let offerId: string;

async function user(role: string, surface: Surface, opts: { zones?: string[]; mfa?: boolean } = {}) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  for (const z of opts.zones ?? []) await db.insert(staffZones).values({ userId: u.id, zoneId: z });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (opts.mfa)
    await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}` };
}

/** A fresh COD order for a new customer: 2 × ৳140 in Banani → ৳370. */
async function newOrder() {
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
  await setCartItem(db, { userId: c.userId }, { variantId: variant, quantity: 2 });
  const slotId = (await getSlots(db, "BANANI")).find((s) => s.available)!.id;
  const res = await placeOrder(
    db,
    c.userId,
    {
      addressId: a.id,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa: 37_000,
      idempotencyKey: randomUUID(),
    },
    meta,
  );
  return { ...c, orderId: res.order.id, slotId };
}

const send = (path: string, cookie: string, body: unknown) =>
  new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;
const offer = async () => (await db.select().from(storeOffers).where(eq(storeOffers.id, offerId)))[0];
const order = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];

beforeAll(async () => {
  await seedReferenceData(db);
  const zs = await db.select().from(serviceZones);
  banani = zs.find((z) => z.code === "BANANI")!.id;
  gulshan1 = zs.find((z) => z.code === "GULSHAN_1")!.id;
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "bakery"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "state-test-bread", nameEn: "Bread", nameBn: "রুটি" })
    .returning();
  const [v] = await db
    .insert(productVariants)
    .values({ productId: p.id, sku: "ST-BREAD", label: "400 g", netQty: 400, unit: "g", pricePaisa: 14_000 })
    .returning();
  variant = v.id;
  const [s] = await db
    .insert(stores)
    .values({ zoneId: banani, slug: "st-bakery", name: "Bakery", addressText: "Road 3", status: "active" })
    .returning();
  [{ id: offerId }] = await db
    .insert(storeOffers)
    .values({ storeId: s.id, variantId: variant, costPricePaisa: 10_000, stockQty: 1000 })
    .returning();
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("customer cancellation", () => {
  it("releases stock, the slot place, store work and the COD payment", async () => {
    const before = await offer();
    const o = await newOrder();
    const [slotBooked] = await db.select().from(deliverySlots).where(eq(deliverySlots.id, o.slotId));
    expect((await offer()).reservedQty).toBe(before.reservedQty + 2);

    const res = await cancelPost(send(`/x`, o.cookie, { reason: "Ordered by mistake" }), params(o.orderId));
    expect(res.status).toBe(200);
    expect((await read(res)).order).toMatchObject({ status: "cancelled", version: 1 });

    expect((await offer()).reservedQty).toBe(before.reservedQty);
    expect((await db.select().from(deliverySlots).where(eq(deliverySlots.id, o.slotId)))[0].booked).toBe(
      slotBooked.booked - 1,
    );
    const [sr] = await db.select().from(sourcingRequests).where(eq(sourcingRequests.orderId, o.orderId));
    expect(sr.status).toBe("cancelled");
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, o.orderId));
    expect(pay.status).toBe("cancelled");
    const row = await order(o.orderId);
    expect(row.cancelReason).toBe("Ordered by mistake");
    expect(row.cancelledAt).not.toBeNull();
    const history = await db
      .select()
      .from(orderStatusHistory)
      .where(eq(orderStatusHistory.orderId, o.orderId));
    expect(history.map((h) => h.toStatus)).toEqual(["placed", "cancelled"]);
    expect(
      await db.$count(
        outboxEvents,
        and(eq(outboxEvents.aggregateId, o.orderId), eq(outboxEvents.eventType, "order.status_changed")),
      ),
    ).toBe(1);
    expect(
      await db.$count(
        auditLogs,
        and(eq(auditLogs.targetId, o.orderId), eq(auditLogs.action, "order.cancelled")),
      ),
    ).toBe(1);

    // Cancelling twice is not possible, and releases nothing more.
    expect((await cancelPost(send(`/x`, o.cookie, {}), params(o.orderId))).status).toBe(409);
    expect((await offer()).reservedQty).toBe(before.reservedQty);
  });

  it("stops once sourcing has started, and never touches another customer's order", async () => {
    const o = await newOrder();
    const stranger = await user("customer", "shop");
    expect((await cancelPost(send(`/x`, stranger.cookie, {}), params(o.orderId))).status).toBe(404);

    const ops = await user("ops_agent", "ops", { zones: [banani] });
    await transitionPost(send("/x", ops.cookie, { to: "confirmed", expectedVersion: 0 }), params(o.orderId));
    await transitionPost(send("/x", ops.cookie, { to: "sourcing", expectedVersion: 1 }), params(o.orderId));
    const late = await cancelPost(send(`/x`, o.cookie, {}), params(o.orderId));
    expect(late.status).toBe(409);
    expect((await read(late)).error.message).toMatch(/contact support/);
  });
});

describe("operations", () => {
  it("limits agents to their zones on the board and in transitions", async () => {
    const o = await newOrder();
    const bananiAgent = await user("ops_agent", "ops", { zones: [banani] });
    const g1Agent = await user("ops_agent", "ops", { zones: [gulshan1] });

    const board = await read(
      await opsOrdersGet(
        new Request(`${ORIGIN}/api/v1/ops/orders?status=placed`, { headers: { cookie: bananiAgent.cookie } }),
      ),
    );
    expect(board.items.map((i: { id: string }) => i.id)).toContain(o.orderId);
    expect(JSON.stringify(board)).not.toMatch(/\+8801|recipient/);
    const other = await read(
      await opsOrdersGet(new Request(`${ORIGIN}/api/v1/ops/orders`, { headers: { cookie: g1Agent.cookie } })),
    );
    expect(other.items.map((i: { id: string }) => i.id)).not.toContain(o.orderId);

    expect(
      (
        await transitionPost(
          send("/x", g1Agent.cookie, { to: "confirmed", expectedVersion: 0 }),
          params(o.orderId),
        )
      ).status,
    ).toBe(404);
    const stale = await transitionPost(
      send("/x", bananiAgent.cookie, { to: "confirmed", expectedVersion: 5 }),
      params(o.orderId),
    );
    expect(stale.status).toBe(409);
    expect((await read(stale)).error.details.reason).toBe("stale_version");
    const ok = await transitionPost(
      send("/x", bananiAgent.cookie, { to: "confirmed", expectedVersion: 0 }),
      params(o.orderId),
    );
    expect(ok.status).toBe(200);
    expect((await order(o.orderId)).confirmedAt).not.toBeNull();

    // Skipping steps is refused; cancelling needs a reason.
    expect(
      (
        await transitionPost(
          send("/x", bananiAgent.cookie, { to: "packed", expectedVersion: 1 }),
          params(o.orderId),
        )
      ).status,
    ).toBe(409);
    expect(
      (
        await transitionPost(
          send("/x", bananiAgent.cookie, { to: "cancelled", expectedVersion: 1 }),
          params(o.orderId),
        )
      ).status,
    ).toBe(400);
    const cancelled = await transitionPost(
      send("/x", bananiAgent.cookie, { to: "cancelled", expectedVersion: 1, reason: "Store closed" }),
      params(o.orderId),
    );
    expect(cancelled.status).toBe(200);
  });

  it("waits for every item before availability is confirmed, and leaves delivery to riders", async () => {
    const o = await newOrder();
    const agent = await user("ops_agent", "ops", { zones: [banani] });
    const step = (to: string, v: number, cookie = agent.cookie, extra = {}) =>
      transitionPost(send("/x", cookie, { to, expectedVersion: v, ...extra }), params(o.orderId));

    await step("confirmed", 0);
    await step("sourcing", 1);
    const blocked = await step("availability_confirmed", 2);
    expect(blocked.status).toBe(409);
    expect((await read(blocked)).error.details.reason).toBe("items_unresolved");

    await db
      .update(orderItems)
      .set({ fulfilmentStatus: "available" })
      .where(eq(orderItems.orderId, o.orderId));
    expect((await step("availability_confirmed", 2)).status).toBe(200);
    expect((await step("packed", 3)).status).toBe(200);
    expect((await step("delivery_assigned", 4)).status).toBe(200);
    expect((await step("picked_up", 5)).status).toBe(409); // rider app only

    // An ops manager can override with a written reason (and two-factor).
    const manager = await user("ops_manager", "ops", { mfa: true });
    expect((await step("picked_up", 5, manager.cookie, { override: true, reason: "short" })).status).toBe(
      400,
    );
    expect(
      (await step("picked_up", 5, agent.cookie, { override: true, reason: "Rider app was down today" }))
        .status,
    ).toBe(403);
    const before = await offer();
    for (const [to, v] of [
      ["picked_up", 5],
      ["out_for_delivery", 6],
      ["delivered", 7],
    ] as const) {
      expect(
        (await step(to, v, manager.cookie, { override: true, reason: "Rider app was down today" })).status,
      ).toBe(200);
    }
    const after = await offer();
    expect(after.stockQty).toBe(before.stockQty - 2);
    expect(after.reservedQty).toBe(before.reservedQty - 2);
    expect((await order(o.orderId)).deliveredAt).not.toBeNull();
    expect(
      await db.$count(
        auditLogs,
        and(eq(auditLogs.targetId, o.orderId), eq(auditLogs.action, "order.status_overridden")),
      ),
    ).toBe(3);
    // Delivered is final.
    expect(
      (await step("cancelled", 8, manager.cookie, { override: true, reason: "Customer changed mind" }))
        .status,
    ).toBe(409);
  });
});

describe("system moves", () => {
  it("expires unpaid online orders and frees what they held", async () => {
    const o = await newOrder();
    const before = await offer();
    // Simulate an online order that was never paid, placed 31 minutes ago.
    await db
      .update(orders)
      .set({ status: "pending_payment", placedAt: new Date(Date.now() - 31 * 60_000) })
      .where(eq(orders.id, o.orderId));
    expect(await expireUnpaidOrders(db)).toBeGreaterThanOrEqual(1);
    const row = await order(o.orderId);
    expect(row.status).toBe("payment_failed");
    expect((await offer()).reservedQty).toBe(before.reservedQty - 2);
    const [h] = await db
      .select()
      .from(orderStatusHistory)
      .where(
        and(eq(orderStatusHistory.orderId, o.orderId), eq(orderStatusHistory.toStatus, "payment_failed")),
      );
    expect(h.actorRole).toBe("system:payment_timeout");
  });
});
