import { randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as proposePost } from "@/app/api/v1/ops/order-items/[id]/substitutions/route";
import { POST as opsDecidePost } from "@/app/api/v1/ops/substitutions/[id]/decision/route";
import { GET as mySubsGet } from "@/app/api/v1/me/orders/[id]/substitutions/route";
import { POST as myDecidePost } from "@/app/api/v1/me/substitutions/[id]/decision/route";
import { POST as pickPost } from "@/app/api/v1/store/order-items/[id]/pick/route";
import { POST as acceptPost } from "@/app/api/v1/store/sourcing-requests/[id]/accept/route";
import { loadPrincipal } from "../../auth/authorize";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession, getSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  categories,
  orderItems,
  orders,
  productSubstitutions,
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
import { expireSubstitutions } from "./substitution.service";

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
  await setCartItem(
    db,
    { userId: c.userId },
    { variantId: v.rice, quantity: 2, substitutionPreference: "call_me" },
  );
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
    .values({ categoryId: cat.id, slug: "substitution-test-basket", nameEn: "Basket", nameBn: "ঝুড়ি" })
    .returning();
  const rows = await db
    .insert(productVariants)
    .values([
      { productId: p.id, sku: "SUB-RICE", label: "1 kg rice", netQty: 1, unit: "kg", pricePaisa: 14_000 },
      {
        productId: p.id,
        sku: "SUB-FISH",
        label: "Rui, per kg",
        soldBy: "weight",
        netQty: 1,
        unit: "kg",
        pricePaisa: 60_000,
      },
      { productId: p.id, sku: "SUB-OIL", label: "1 l oil", netQty: 1, unit: "l", pricePaisa: 19_000 },
    ])
    .returning();
  [v.rice, v.fish, v.oil] = rows.map((r) => r.id);
  const ss = await db
    .insert(stores)
    .values([
      { zoneId: banani, slug: "sub-market", name: "Market", addressText: "Road 7", status: "active" },
      { zoneId: banani, slug: "sub-other", name: "Other", addressText: "Road 8", status: "active" },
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

const subOf = async (id: string) =>
  (await db.select().from(productSubstitutions).where(eq(productSubstitutions.id, id)))[0];
const lineOf = async (id: string) => (await db.select().from(orderItems).where(eq(orderItems.id, id)))[0];

async function sourcingOrder() {
  const o = await newConfirmedOrder(ops);
  expect((await acceptPost(post(picker.cookie), params(o.requestId))).status).toBe(200);
  return o;
}

describe("substitutions", () => {
  it("never raises a prepaid order: no dearer items, no price rise, no extra weight", async () => {
    const o = await sourcingOrder();
    // Test shortcut: the order was paid online (the PayStation flow has its own tests).
    await db.update(orders).set({ paymentMethod: "paystation" }).where(eq(orders.id, o.orderId));

    const rise = await proposePost(
      post(ops.cookie, { kind: "price_change", unitPricePaisa: 16_000 }),
      params(o.line(v.rice)),
    );
    expect(rise.status).toBe(409);
    expect((await read(rise)).error.details.reason).toBe("prepaid_no_increase");

    // Fish weighed heavier than ordered: charged at most what was ordered (no tolerance).
    const fish = await lineOf(o.line(v.fish));
    await pickPost(
      post(picker.cookie, {
        result: "picked",
        finalWeightG: Math.round((fish.estimatedWeightG ?? 1000) * 1.08),
      }),
      params(o.line(v.fish)),
    );
    expect((await lineOf(o.line(v.fish))).lineTotalPaisa).toBe(fish.unitPricePaisa * fish.quantity);

    // Rice (2 × ৳140) not found: a cheaper replacement is fine, a dearer one is refused.
    await pickPost(post(picker.cookie, { result: "not_found" }), params(o.line(v.rice)));
    const dearer = await proposePost(
      post(ops.cookie, { kind: "replacement", variantId: v.fish, quantity: 1 }),
      params(o.line(v.rice)),
    );
    expect(dearer.status).toBe(409);
    const cheaper = await proposePost(
      post(ops.cookie, { kind: "replacement", variantId: v.oil, quantity: 1 }),
      params(o.line(v.rice)),
    );
    expect(cheaper.status).toBe(201);
  });

  it("applies a cheaper best-match substitute at once", async () => {
    const o = await sourcingOrder();
    // Fish (best match) not found → ops offer 2 × rice instead (৳280 vs ৳1,200).
    await pickPost(post(picker.cookie, { result: "not_found" }), params(o.line(v.fish)));
    const res = await proposePost(
      post(ops.cookie, { kind: "replacement", variantId: v.rice, quantity: 2 }),
      params(o.line(v.fish)),
    );
    expect(res.status).toBe(201);
    const { substitution } = await read(res);
    expect(substitution).toMatchObject({
      status: "accepted",
      requiresApproval: false,
      priceDiffPaisa: 28_000 - 120_000,
    });
    expect((await lineOf(o.line(v.fish))).fulfilmentStatus).toBe("substituted");
    const lines = await db
      .select()
      .from(orderItems)
      .where(eq(orderItems.substitutesItemId, o.line(v.fish)));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      fulfilmentStatus: "allocated",
      quantity: 2,
      lineTotalPaisa: 28_000,
      storeId,
    });
    const row = await orderRow(o.orderId);
    expect(row.status).toBe("sourcing");
    expect(row.subtotalPaisa).toBe(28_000 + 28_000 + 19_000);
    // A second proposal on the same line is refused.
    expect(
      (
        await proposePost(
          post(ops.cookie, { kind: "replacement", variantId: v.oil, quantity: 1 }),
          params(o.line(v.fish)),
        )
      ).status,
    ).toBe(409);
  });

  it("waits for the customer on a price rise, then applies it when accepted", async () => {
    const o = await sourcingOrder();
    const res = await proposePost(
      post(ops.cookie, { kind: "price_change", unitPricePaisa: 16_000 }),
      params(o.line(v.rice)),
    );
    const { substitution } = await read(res);
    expect(substitution).toMatchObject({ status: "proposed", requiresApproval: true, priceDiffPaisa: 4_000 });
    let row = await orderRow(o.orderId);
    expect(row.status).toBe("awaiting_customer_approval");
    expect(row.approvalExpiresAt).not.toBeNull();
    expect((await lineOf(o.line(v.rice))).fulfilmentStatus).toBe("price_changed");

    // The store keeps picking other lines meanwhile.
    expect((await pickPost(post(picker.cookie, { result: "picked" }), params(o.line(v.oil)))).status).toBe(
      200,
    );

    // The customer sees it; another customer cannot decide it.
    const list = await read(
      await mySubsGet(
        new Request(`${ORIGIN}/x`, { headers: { cookie: o.customer.cookie } }),
        params(o.orderId),
      ),
    );
    expect(list.items).toHaveLength(1);
    expect(JSON.stringify(list)).not.toMatch(/storeId|costPrice/);
    const stranger = await user("customer", "shop");
    expect(
      (await myDecidePost(post(stranger.cookie, { accept: true }), params(substitution.id))).status,
    ).toBe(404);

    expect(
      (await myDecidePost(post(o.customer.cookie, { accept: true }), params(substitution.id))).status,
    ).toBe(200);
    expect((await subOf(substitution.id)).status).toBe("accepted");
    expect(await lineOf(o.line(v.rice))).toMatchObject({
      fulfilmentStatus: "allocated",
      unitPricePaisa: 16_000,
      lineTotalPaisa: 32_000,
    });
    row = await orderRow(o.orderId);
    expect(row.status).toBe("sourcing");
    expect(row.approvalExpiresAt).toBeNull();
    expect(row.subtotalPaisa).toBe(32_000 + 120_000 + 19_000);
    expect(
      (await myDecidePost(post(o.customer.cookie, { accept: true }), params(substitution.id))).status,
    ).toBe(409);
  });

  it("drops the line when the customer says no, or ops record a no after a call", async () => {
    const o = await sourcingOrder();
    await pickPost(post(picker.cookie, { result: "not_found" }), params(o.line(v.rice)));
    // Rice is "call me": always waits, even when cheaper.
    const { substitution } = await read(
      await proposePost(
        post(ops.cookie, { kind: "replacement", variantId: v.oil, quantity: 1 }),
        params(o.line(v.rice)),
      ),
    );
    expect(substitution).toMatchObject({ status: "proposed", requiresApproval: true });
    expect((await opsDecidePost(post(ops.cookie, { accept: false }), params(substitution.id))).status).toBe(
      400,
    );
    expect(
      (
        await opsDecidePost(
          post(ops.cookie, { accept: false, note: "Customer said no on the phone" }),
          params(substitution.id),
        )
      ).status,
    ).toBe(200);
    expect((await lineOf(o.line(v.rice))).fulfilmentStatus).toBe("removed");
    const row = await orderRow(o.orderId);
    expect(row.status).toBe("sourcing");
    expect(row.subtotalPaisa).toBe(120_000 + 19_000);
  });

  it("expires an unanswered proposal after the timeout and frees the stock", async () => {
    const o = await sourcingOrder();
    const before = await offerRow(v.rice);
    const { substitution } = await read(
      await proposePost(
        post(ops.cookie, { kind: "price_change", unitPricePaisa: 20_000 }),
        params(o.line(v.rice)),
      ),
    );
    const late = new Date(Date.now() + 11 * 60_000);
    expect(await expireSubstitutions(db, new Date())).toBe(0);
    expect(await expireSubstitutions(db, late)).toBeGreaterThanOrEqual(1);
    expect((await subOf(substitution.id)).status).toBe("expired");
    expect((await lineOf(o.line(v.rice))).fulfilmentStatus).toBe("removed");
    expect((await offerRow(v.rice)).reservedQty).toBe(before.reservedQty - 2);
    expect((await orderRow(o.orderId)).status).toBe("sourcing");
    expect(
      (await myDecidePost(post(o.customer.cookie, { accept: true }), params(substitution.id))).status,
    ).toBe(409);
  });

  it("refuses substitutes the customer did not want, and an ops agent outside the zone", async () => {
    const o = await sourcingOrder();
    await pickPost(post(picker.cookie, { result: "not_found" }), params(o.line(v.oil)));
    expect((await lineOf(o.line(v.oil))).fulfilmentStatus).toBe("removed"); // no_substitute
    expect(
      (
        await proposePost(
          post(ops.cookie, { kind: "replacement", variantId: v.rice, quantity: 1 }),
          params(o.line(v.oil)),
        )
      ).status,
    ).toBe(409);
    const [{ id: gulshan1 }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "GULSHAN_1"));
    const far = await user("ops_agent", "ops", { zones: [gulshan1] });
    expect(
      (
        await proposePost(
          post(far.cookie, { kind: "price_change", unitPricePaisa: 1 }),
          params(o.line(v.rice)),
        )
      ).status,
    ).toBe(404);
  });
});
