import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as assignPost } from "@/app/api/v1/ops/orders/[id]/assign-rider/route";
import { POST as reconcilePost } from "@/app/api/v1/ops/cod-collections/[id]/reconcile/route";
import { POST as rAccept } from "@/app/api/v1/rider/assignments/[id]/accept/route";
import { POST as rDeliver } from "@/app/api/v1/rider/assignments/[id]/deliver/route";
import { POST as rFail } from "@/app/api/v1/rider/assignments/[id]/fail/route";
import { POST as rPickup } from "@/app/api/v1/rider/assignments/[id]/pickup/route";
import { POST as rStart } from "@/app/api/v1/rider/assignments/[id]/start/route";
import { GET as rList } from "@/app/api/v1/rider/assignments/route";
import { GET as rEarnings } from "@/app/api/v1/rider/earnings/route";
import { POST as pickPost } from "@/app/api/v1/store/order-items/[id]/pick/route";
import { POST as acceptPost } from "@/app/api/v1/store/sourcing-requests/[id]/accept/route";
import { POST as readyPost } from "@/app/api/v1/store/sourcing-requests/[id]/ready/route";
import { loadPrincipal } from "../../auth/authorize";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession, getSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  categories,
  codCollections,
  deliveryAssignments,
  deliveryPersonnel,
  notifications,
  orderItems,
  orders,
  payments,
  riderEarnings,
  sessions,
  products,
  productVariants,
  roles,
  serviceZones,
  sourcingRequests,
  staffZones,
  storeOffers,
  stores,
  storeStaff,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { setCartItem } from "../cart/cart.service";
import { placeOrder } from "../orders/checkout.service";
import { getOpsOrder } from "../orders/ops-orders.query";
import { getMyDeliveryCode } from "../orders/orders.query";
import { getAdminOverview } from "../reports/overview.query";
import { transitionOrder } from "../orders/transition.service";
import { getSlots } from "../zones/zones.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.6.0.1", userAgent: "vitest", requestId: "t" };

let banani: string;
let storeId: string;
const v: Record<"rice" | "fish" | "oil", string> = { rice: "", fish: "", oil: "" };
const offers: Record<string, string> = {};

async function user(role: string, surface: Surface, opts: { zones?: string[]; store?: string } = {}) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  for (const z of opts.zones ?? []) await db.insert(staffZones).values({ userId: u.id, zoneId: z });
  if (opts.store) await db.insert(storeStaff).values({ userId: u.id, storeId: opts.store });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}`, token: s.token };
}

/** Order: 2 × rice ৳140, 2 kg fish ৳600/kg, 1 × oil ৳190 (don't substitute) = ৳1,670 → free delivery. */
async function newConfirmedOrder(ops: { token: string }) {
  // An earlier "not found" empties the shelf; restock so each order can be placed.
  await db
    .update(storeOffers)
    .set({ stockQty: sql`${storeOffers.reservedQty} + 50` })
    .where(eq(storeOffers.storeId, storeId));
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
  await setCartItem(db, { userId: c.userId }, { variantId: v.rice, quantity: 2 });
  await setCartItem(db, { userId: c.userId }, { variantId: v.fish, quantity: 2 });
  await setCartItem(
    db,
    { userId: c.userId },
    { variantId: v.oil, quantity: 1, substitutionPreference: "no_substitute" },
  );
  const slotId = (await getSlots(db, "BANANI")).find((s) => s.available)!.id;
  const { order } = await placeOrder(
    db,
    c.userId,
    {
      addressId: a.id,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa: 167_000,
      idempotencyKey: randomUUID(),
    },
    meta,
  );
  const principal = await loadPrincipal(db, (await getSession(db, ops.token, "ops"))!);
  await transitionOrder(db, { kind: "staff", principal }, order.id, { to: "confirmed", expectedVersion: 0 });
  const [req] = await db.select().from(sourcingRequests).where(eq(sourcingRequests.orderId, order.id));
  const lines = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  const line = (variantId: string) => lines.find((l) => l.variantId === variantId)!.id;
  return { orderId: order.id, requestId: req.id, line, customer: c };
}

const post = (cookie: string, body: unknown = {}) =>
  new Request(`${ORIGIN}/x`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;
const orderRow = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];

let ops: Awaited<ReturnType<typeof user>>;
let picker: Awaited<ReturnType<typeof user>>;

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: banani }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "meat-fish"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "delivery-test-basket", nameEn: "Basket", nameBn: "ঝুড়ি" })
    .returning();
  const rows = await db
    .insert(productVariants)
    .values([
      { productId: p.id, sku: "DLV-RICE", label: "1 kg rice", netQty: 1, unit: "kg", pricePaisa: 14_000 },
      {
        productId: p.id,
        sku: "DLV-FISH",
        label: "Rui, per kg",
        soldBy: "weight",
        netQty: 1,
        unit: "kg",
        pricePaisa: 60_000,
      },
      { productId: p.id, sku: "DLV-OIL", label: "1 l oil", netQty: 1, unit: "l", pricePaisa: 19_000 },
    ])
    .returning();
  [v.rice, v.fish, v.oil] = rows.map((r) => r.id);
  const ss = await db
    .insert(stores)
    .values([
      { zoneId: banani, slug: "dlv-market", name: "Market", addressText: "Road 7", status: "active" },
      { zoneId: banani, slug: "dlv-other", name: "Other", addressText: "Road 8", status: "active" },
    ])
    .returning();
  [storeId] = ss.map((s) => s.id);
  for (const variantId of Object.values(v)) {
    const [o] = await db
      .insert(storeOffers)
      .values({ storeId, variantId, costPricePaisa: 1_000, stockQty: 50 })
      .returning();
    offers[variantId] = o.id;
  }
  ops = await user("ops_agent", "ops", { zones: [banani] });
  picker = await user("store_staff", "store", { store: storeId });
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

async function rider(zones: string[]) {
  const r = await user("rider", "rider", { zones });
  await db.insert(deliveryPersonnel).values({ userId: r.userId, status: "available" });
  return r;
}
const get = (cookie: string, q = "") => new Request(`${ORIGIN}/x${q}`, { headers: { cookie } });
const assignmentOf = async (id: string) =>
  (await db.select().from(deliveryAssignments).where(eq(deliveryAssignments.id, id)))[0];

/** Confirmed → store accepts and picks everything (fish weighed at 2 kg) → ready → ops pack. */
async function packedOrder() {
  const o = await newConfirmedOrder(ops);
  await acceptPost(post(picker.cookie), params(o.requestId));
  await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.rice)));
  await pickPost(post(picker.cookie, { result: "picked", finalWeightG: 2_000 }), params(o.line(v.fish)));
  await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.oil)));
  expect((await readyPost(post(picker.cookie, { bagCount: 2 }), params(o.requestId))).status).toBe(200);
  const principal = await loadPrincipal(db, (await getSession(db, ops.token, "ops"))!);
  await transitionOrder(db, { kind: "staff", principal }, o.orderId, { to: "packed" });
  return o;
}
async function codeFor(orderId: string, n = 0) {
  const rows = await db
    .select()
    .from(notifications)
    .where(
      and(
        eq(notifications.channel, "in_app"),
        eq(notifications.templateKey, "delivery_code"),
        sql`${notifications.payload}->>'orderId' = ${orderId}`,
      ),
    )
    .orderBy(notifications.createdAt);
  return String(rows[n].payload.code);
}

describe("delivery", () => {
  it("runs assign → accept → pickup → start → deliver with the customer's code and cash", async () => {
    const o = await packedOrder();
    const rd = await rider([banani]);
    const stranger = await rider([banani]);
    const [{ id: gulshan1 }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "GULSHAN_1"));
    const farRider = await rider([gulshan1]);
    expect((await assignPost(post(ops.cookie, { riderId: farRider.userId }), params(o.orderId))).status).toBe(
      400,
    );

    const res = await assignPost(post(ops.cookie, { riderId: rd.userId }), params(o.orderId));
    expect(res.status).toBe(201);
    const { assignment } = await read(res);
    expect(JSON.stringify(assignment)).not.toMatch(/OtpHash/);
    expect((await orderRow(o.orderId)).status).toBe("delivery_assigned");
    expect((await assignPost(post(ops.cookie, { riderId: rd.userId }), params(o.orderId))).status).toBe(409);
    const code = await codeFor(o.orderId);
    expect(code).toMatch(/^\d{4}$/);

    // Before pickup the phone is masked; another rider cannot touch it.
    let list = await read(await rList(get(rd.cookie)));
    let mine = list.items.find((i: { id: string }) => i.id === assignment.id);
    expect(mine.customer.phone).toBe("+880171****678");
    expect(mine.collectPaisa).toBe(167_000);
    expect(mine.pickups).toEqual([
      expect.objectContaining({ storeName: "Market", bagCount: 2, status: "ready" }),
    ]);
    expect((await rAccept(post(stranger.cookie), params(assignment.id))).status).toBe(404);

    expect((await rAccept(post(rd.cookie), params(assignment.id))).status).toBe(200);
    expect((await rStart(post(rd.cookie), params(assignment.id))).status).toBe(409);
    expect((await rPickup(post(rd.cookie), params(assignment.id))).status).toBe(200);
    expect((await orderRow(o.orderId)).status).toBe("picked_up");
    list = await read(await rList(get(rd.cookie)));
    mine = list.items.find((i: { id: string }) => i.id === assignment.id);
    expect(mine.customer.phone).toBe("+8801712345678");
    expect((await rStart(post(rd.cookie), params(assignment.id))).status).toBe(200);
    expect((await orderRow(o.orderId)).status).toBe("out_for_delivery");

    const wrong = code === "0000" ? "1111" : "0000";
    const bad = await rDeliver(
      post(rd.cookie, { code: wrong, collectedPaisa: 167_000 }),
      params(assignment.id),
    );
    expect(bad.status).toBe(400);
    expect((await read(bad)).error.details).toMatchObject({ reason: "wrong_code", attemptsLeft: 4 });
    expect((await rDeliver(post(rd.cookie, { code }), params(assignment.id))).status).toBe(400); // cash missing
    const ok = await rDeliver(
      post(rd.cookie, { code, collectedPaisa: 165_000, distanceM: 1_200 }),
      params(assignment.id),
    );
    expect(ok.status).toBe(200);
    expect((await read(ok)).earningPaisa).toBeGreaterThanOrEqual(3_000);

    const row = await orderRow(o.orderId);
    expect(row.status).toBe("delivered");
    expect(row.deliveredAt).not.toBeNull();
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, o.orderId));
    expect(pay.status).toBe("succeeded");
    const [cash] = await db.select().from(codCollections).where(eq(codCollections.orderId, o.orderId));
    expect(cash).toMatchObject({ expectedPaisa: 167_000, collectedPaisa: 165_000, status: "collected" });
    expect(await db.$count(riderEarnings, eq(riderEarnings.assignmentId, assignment.id))).toBe(1);
    const earnings = await read(await rEarnings(get(rd.cookie)));
    expect(earnings.items).toHaveLength(1);
    expect(earnings.totals.unpaidPaisa).toBe(earnings.items[0].totalPaisa);
    expect(
      (await db.select().from(deliveryPersonnel).where(eq(deliveryPersonnel.userId, rd.userId)))[0].status,
    ).toBe("available");

    // Shift end: ৳20 short needs a reason; only managers reconcile.
    const manager = await user("ops_manager", "ops");
    const [s] = await db.select().from(sessions).where(eq(sessions.userId, manager.userId));
    await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.id));
    expect((await reconcilePost(post(ops.cookie, {}), params(cash.id))).status).toBe(403);
    expect((await reconcilePost(post(manager.cookie, {}), params(cash.id))).status).toBe(400);
    const done = await reconcilePost(
      post(manager.cookie, { discrepancyReason: "Customer paid ৳20 less, agreed by phone" }),
      params(cash.id),
    );
    expect((await read(done)).collection.status).toBe("reconciled");
  });

  it("handles a failed attempt and a second try with a new code", async () => {
    const o = await packedOrder();
    const rd = await rider([banani]);
    const { assignment } = await read(
      await assignPost(post(ops.cookie, { riderId: rd.userId }), params(o.orderId)),
    );
    await rPickup(post(rd.cookie), params(assignment.id));
    await rStart(post(rd.cookie), params(assignment.id));
    expect((await rFail(post(rd.cookie, { reason: "other" }), params(assignment.id))).status).toBe(400);
    expect(
      (await rFail(post(rd.cookie, { reason: "customer_unreachable" }), params(assignment.id))).status,
    ).toBe(200);
    expect((await assignmentOf(assignment.id)).status).toBe("failed");
    expect((await orderRow(o.orderId)).status).toBe("delivery_failed");

    const again = await read(await assignPost(post(ops.cookie, { riderId: rd.userId }), params(o.orderId)));
    expect(again.assignment).toMatchObject({ attemptNo: 2, status: "picked_up" });
    expect((await orderRow(o.orderId)).status).toBe("delivery_failed");
    expect((await rStart(post(rd.cookie), params(again.assignment.id))).status).toBe(200);
    expect((await orderRow(o.orderId)).status).toBe("out_for_delivery");
    const first = await codeFor(o.orderId, 0);
    const second = await codeFor(o.orderId, 1);
    if (first !== second) {
      // The old code is dead.
      expect(
        (
          await rDeliver(
            post(rd.cookie, { code: first, collectedPaisa: 167_000 }),
            params(again.assignment.id),
          )
        ).status,
      ).toBe(400);
    }
    expect(
      (
        await rDeliver(
          post(rd.cookie, { code: second, collectedPaisa: 167_000 }),
          params(again.assignment.id),
        )
      ).status,
    ).toBe(200);
    expect((await orderRow(o.orderId)).status).toBe("delivered");
  });

  it("locks the code after five wrong tries", async () => {
    const o = await packedOrder();
    const rd = await rider([banani]);
    const { assignment } = await read(
      await assignPost(post(ops.cookie, { riderId: rd.userId }), params(o.orderId)),
    );
    await rPickup(post(rd.cookie), params(assignment.id));
    await rStart(post(rd.cookie), params(assignment.id));
    const code = await codeFor(o.orderId);
    const wrong = code === "0000" ? "1111" : "0000";
    for (let i = 0; i < 5; i++)
      await rDeliver(post(rd.cookie, { code: wrong, collectedPaisa: 1 }), params(assignment.id));
    const locked = await rDeliver(post(rd.cookie, { code, collectedPaisa: 167_000 }), params(assignment.id));
    expect(locked.status).toBe(429);
    expect((await orderRow(o.orderId)).status).toBe("out_for_delivery");
  });

  it("gives ops one order with scope, contact rules and next moves; the customer sees the live code", async () => {
    const o = await packedOrder();
    const principalOf = async (u: { token: string }, surface: Surface) =>
      loadPrincipal(db, (await getSession(db, u.token, surface))!);

    const inZone = await getOpsOrder(db, await principalOf(ops, "ops"), o.orderId);
    expect(inZone.status).toBe("packed");
    expect(inZone.customer?.phone).toBe("+8801712345678");
    expect(inZone.can.assignRider).toBe(true);
    expect(inZone.nextMoves).not.toContain("delivery_assigned");
    expect(inZone.lines).toHaveLength(3);
    expect(inZone.sourcing[0].status).toBe("ready");

    const [g1] = await db.select().from(serviceZones).where(eq(serviceZones.code, "GULSHAN_1"));
    const elsewhere = await user("ops_agent", "ops", { zones: [g1.id] });
    await expect(getOpsOrder(db, await principalOf(elsewhere, "ops"), o.orderId)).rejects.toMatchObject({
      code: "not_found",
    });

    expect(await getMyDeliveryCode(db, o.customer.userId, o.orderId, "packed")).toBeNull();
    const r = await rider([banani]);
    expect((await assignPost(post(ops.cookie, { riderId: r.userId }), params(o.orderId))).status).toBe(201);
    const code = await getMyDeliveryCode(db, o.customer.userId, o.orderId, "delivery_assigned");
    expect(code).toMatch(/^\d{4}$/);
    // Another customer never gets it.
    const other = await user("customer", "shop");
    expect(await getMyDeliveryCode(db, other.userId, o.orderId, "delivery_assigned")).toBeNull();
  });

  it("counts the admin overview live, for admins only", async () => {
    const admin = await user("admin", "admin");
    const p = await loadPrincipal(db, (await getSession(db, admin.token, "admin"))!);
    const before = await getAdminOverview(db, p);
    await newConfirmedOrder(ops);
    const after = await getAdminOverview(db, p);
    expect(after.today.orders).toBe(before.today.orders + 1);
    expect(after.openOrders).toBe(before.openOrders + 1);
    expect(after.activeProducts).toBeGreaterThan(0);
    const agent = await loadPrincipal(db, (await getSession(db, ops.token, "ops"))!);
    await expect(getAdminOverview(db, agent)).rejects.toMatchObject({ code: "forbidden" });
  });
});
