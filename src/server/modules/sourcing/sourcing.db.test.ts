import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as removePost } from "@/app/api/v1/ops/order-items/[id]/remove/route";
import { POST as pickPost } from "@/app/api/v1/store/order-items/[id]/pick/route";
import { POST as acceptPost } from "@/app/api/v1/store/sourcing-requests/[id]/accept/route";
import { POST as readyPost } from "@/app/api/v1/store/sourcing-requests/[id]/ready/route";
import { POST as rejectPost } from "@/app/api/v1/store/sourcing-requests/[id]/reject/route";
import { GET as queueGet } from "@/app/api/v1/store/sourcing-requests/route";
import { loadPrincipal } from "../../auth/authorize";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession, getSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  categories,
  orderItems,
  orders,
  outboxEvents,
  payments,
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
import { transitionOrder } from "../orders/transition.service";
import { getSlots } from "../zones/zones.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.6.0.1", userAgent: "vitest", requestId: "t" };

let banani: string;
let storeId: string;
let otherStoreId: string;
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
  return { orderId: order.id, requestId: req.id, line };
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
const offerRow = async (variantId: string) =>
  (await db.select().from(storeOffers).where(eq(storeOffers.id, offers[variantId])))[0];
const orderRow = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];

let ops: Awaited<ReturnType<typeof user>>;
let picker: Awaited<ReturnType<typeof user>>;

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: banani }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "meat-fish"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "sourcing-test-basket", nameEn: "Basket", nameBn: "ঝুড়ি" })
    .returning();
  const rows = await db
    .insert(productVariants)
    .values([
      { productId: p.id, sku: "SRC-RICE", label: "1 kg rice", netQty: 1, unit: "kg", pricePaisa: 14_000 },
      {
        productId: p.id,
        sku: "SRC-FISH",
        label: "Rui, per kg",
        soldBy: "weight",
        netQty: 1,
        unit: "kg",
        pricePaisa: 60_000,
      },
      { productId: p.id, sku: "SRC-OIL", label: "1 l oil", netQty: 1, unit: "l", pricePaisa: 19_000 },
    ])
    .returning();
  [v.rice, v.fish, v.oil] = rows.map((r) => r.id);
  const ss = await db
    .insert(stores)
    .values([
      { zoneId: banani, slug: "src-market", name: "Market", addressText: "Road 7", status: "active" },
      { zoneId: banani, slug: "src-other", name: "Other", addressText: "Road 8", status: "active" },
    ])
    .returning();
  [storeId, otherStoreId] = ss.map((s) => s.id);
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

describe("store sourcing", () => {
  it("runs accept → pick → ready, moving stock and re-pricing without raising fees", async () => {
    const o = await newConfirmedOrder(ops);
    const outsider = await user("store_staff", "store", { store: otherStoreId });

    // The store sees what to pick, but no customer details or selling prices.
    const queue = await read(
      await queueGet(new Request(`${ORIGIN}/x`, { headers: { cookie: picker.cookie } })),
    );
    const mine = queue.items.find((r: { id: string }) => r.id === o.requestId);
    expect(mine.lines).toHaveLength(3);
    expect(JSON.stringify(queue)).not.toMatch(/\+8801|recipient|unitPrice|lineTotal|grandTotal/);
    const theirs = await read(
      await queueGet(new Request(`${ORIGIN}/x`, { headers: { cookie: outsider.cookie } })),
    );
    expect(theirs.items.map((r: { id: string }) => r.id)).not.toContain(o.requestId);
    expect((await acceptPost(post(outsider.cookie), params(o.requestId))).status).toBe(404);

    // Picking before accepting is refused; accepting starts sourcing.
    expect((await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.rice)))).status).toBe(
      409,
    );
    expect((await acceptPost(post(picker.cookie), params(o.requestId))).status).toBe(200);
    expect((await orderRow(o.orderId)).status).toBe("sourcing");
    expect((await acceptPost(post(picker.cookie), params(o.requestId))).status).toBe(409);

    // Rice found: reserved stock becomes sold stock.
    const riceBefore = await offerRow(v.rice);
    expect((await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.rice)))).status).toBe(
      200,
    );
    const riceAfter = await offerRow(v.rice);
    expect([riceAfter.stockQty, riceAfter.reservedQty]).toEqual([
      riceBefore.stockQty - 2,
      riceBefore.reservedQty - 2,
    ]);
    expect((await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.rice)))).status).toBe(
      409,
    );

    // Oil missing and the customer said "don't substitute": removed, shelf marked empty,
    // total drops ৳1,670 → ৳1,480 and delivery stays free (owner decision: fees never rise).
    expect((await pickPost(post(picker.cookie, { result: "not_found" }), params(o.line(v.oil)))).status).toBe(
      200,
    );
    const oil = await offerRow(v.oil);
    expect(oil.stockQty).toBe(oil.reservedQty);
    let row = await orderRow(o.orderId);
    expect(row).toMatchObject({
      subtotalPaisa: 148_000,
      deliveryFeePaisa: 0,
      smallOrderFeePaisa: 0,
      grandTotalPaisa: 148_000,
    });
    expect(row.pricingSnapshot.breakdown.grandTotalPaisa).toBe(167_000); // checkout snapshot untouched
    const [pay] = await db.select().from(payments).where(eq(payments.orderId, o.orderId));
    expect(pay.amountPaisa).toBe(148_000);
    expect(
      await db.$count(
        outboxEvents,
        and(eq(outboxEvents.aggregateId, o.orderId), eq(outboxEvents.eventType, "order.total_changed")),
      ),
    ).toBe(1);

    // Fish needs its weight; 2.4 kg against 2 kg ordered is charged at most +10%.
    expect((await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.fish)))).status).toBe(
      400,
    );
    expect(
      (await pickPost(post(picker.cookie, { result: "picked", finalWeightG: 2_400 }), params(o.line(v.fish))))
        .status,
    ).toBe(200);
    row = await orderRow(o.orderId);
    expect(row.subtotalPaisa).toBe(28_000 + 132_000);
    // Every line resolved → availability confirmed automatically.
    expect(row.status).toBe("availability_confirmed");

    expect((await readyPost(post(picker.cookie, { bagCount: 2 }), params(o.requestId))).status).toBe(200);
    const [req] = await db.select().from(sourcingRequests).where(eq(sourcingRequests.id, o.requestId));
    expect(req).toMatchObject({ status: "ready", bagCount: 2 });
  });

  it("sends a rejected part back to ops and frees its stock", async () => {
    const o = await newConfirmedOrder(ops);
    const before = await offerRow(v.rice);
    expect((await rejectPost(post(picker.cookie, { reason: "no" }), params(o.requestId))).status).toBe(400);
    expect(
      (await rejectPost(post(picker.cookie, { reason: "Closed for prayer" }), params(o.requestId))).status,
    ).toBe(200);
    expect((await offerRow(v.rice)).reservedQty).toBe(before.reservedQty - 2);
    const lines = await db.select().from(orderItems).where(eq(orderItems.orderId, o.orderId));
    expect(lines.every((l) => l.fulfilmentStatus === "pending" && l.storeId === null)).toBe(true);
    expect(
      await db.$count(
        outboxEvents,
        and(eq(outboxEvents.aggregateId, o.orderId), eq(outboxEvents.eventType, "sourcing.rejected")),
      ),
    ).toBe(1);
  });

  it("lets ops remove a line only while the order is being sourced", async () => {
    const o = await newConfirmedOrder(ops);
    expect(
      (await removePost(post(ops.cookie, { reason: "Customer called" }), params(o.line(v.oil)))).status,
    ).toBe(409);
    await acceptPost(post(picker.cookie), params(o.requestId));
    const before = await offerRow(v.oil);
    expect((await removePost(post(picker.cookie, { reason: "x" }), params(o.line(v.oil)))).status).toBe(401); // store session on ops route
    expect(
      (await removePost(post(ops.cookie, { reason: "Customer called" }), params(o.line(v.oil)))).status,
    ).toBe(200);
    expect((await offerRow(v.oil)).reservedQty).toBe(before.reservedQty - 1);
    expect((await orderRow(o.orderId)).subtotalPaisa).toBe(148_000);
  });
});
