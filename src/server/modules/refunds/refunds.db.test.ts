import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as refundPost } from "@/app/api/v1/ops/orders/[id]/refunds/route";
import { POST as approvePost } from "@/app/api/v1/ops/refunds/[id]/approve/route";
import { POST as completePost } from "@/app/api/v1/ops/refunds/[id]/complete/route";
import { POST as rejectPost } from "@/app/api/v1/ops/refunds/[id]/reject/route";
import { GET as refundsGet } from "@/app/api/v1/ops/refunds/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  categories,
  orders,
  outboxEvents,
  payments,
  products,
  productVariants,
  refunds,
  roles,
  serviceZones,
  sessions,
  staffZones,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { setCartItem } from "../cart/cart.service";
import { placeOrder } from "../orders/checkout.service";
import { getSlots } from "../zones/zones.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.7.0.1", userAgent: "vitest", requestId: "t" };

let banani: string;
let gulshan1: string;
let variant: string;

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

/** A COD order of 2 × ৳600 in Banani (৳1,260 with delivery), in the given status, cash collected. */
async function paidOrder(status: "delivered" | "cancelled") {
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
  const { order } = await placeOrder(
    db,
    c.userId,
    {
      addressId: a.id,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa: 126_000,
      idempotencyKey: randomUUID(),
    },
    meta,
  );
  // Fixture shortcut: the delivery flow is tested elsewhere; here only the money matters.
  await db.update(orders).set({ status }).where(eq(orders.id, order.id));
  await db
    .update(payments)
    .set({ status: "succeeded", verifiedAt: new Date() })
    .where(eq(payments.orderId, order.id));
  return order.id;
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
const paymentOf = async (orderId: string) =>
  (await db.select().from(payments).where(eq(payments.orderId, orderId)))[0];
const key = () => randomUUID();

let agent: Awaited<ReturnType<typeof user>>;
let manager: Awaited<ReturnType<typeof user>>;
let manager2: Awaited<ReturnType<typeof user>>;

beforeAll(async () => {
  await seedReferenceData(db);
  const zs = await db.select().from(serviceZones);
  banani = zs.find((z) => z.code === "BANANI")!.id;
  gulshan1 = zs.find((z) => z.code === "GULSHAN_1")!.id;
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "meat-fish"));
  const [p] = await db
    .insert(products)
    .values({ categoryId: cat.id, slug: "refund-test-beef", nameEn: "Beef", nameBn: "গরুর মাংস" })
    .returning();
  const [v] = await db
    .insert(productVariants)
    .values({ productId: p.id, sku: "RF-BEEF", label: "1 kg", netQty: 1, unit: "pack", pricePaisa: 60_000 })
    .returning();
  variant = v.id;
  const [s] = await db
    .insert(stores)
    .values({ zoneId: banani, slug: "rf-butcher", name: "Butcher", addressText: "Road 9", status: "active" })
    .returning();
  await db
    .insert(storeOffers)
    .values({ storeId: s.id, variantId: variant, costPricePaisa: 50_000, stockQty: 1000 });
  agent = await user("ops_agent", "ops", { zones: [banani] });
  manager = await user("ops_manager", "ops", { mfa: true });
  manager2 = await user("ops_manager", "ops", { mfa: true });
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("refunds", () => {
  it("lets an agent refund up to ৳1,000 and record the cash given back", async () => {
    const orderId = await paidOrder("delivered");
    const far = await user("ops_agent", "ops", { zones: [gulshan1] });
    const body = { amountPaisa: 30_000, reason: "Damaged pack", idempotencyKey: key() };
    expect((await refundPost(post(far.cookie, body), params(orderId))).status).toBe(404);

    const res = await refundPost(post(agent.cookie, body), params(orderId));
    expect(res.status).toBe(201);
    const { refund } = await read(res);
    expect(refund).toMatchObject({ status: "requested", requiresApproval: false, amountPaisa: 30_000 });
    // The same key opens nothing new.
    const again = await read(await refundPost(post(agent.cookie, body), params(orderId)));
    expect(again.refund.id).toBe(refund.id);
    // More than what is left: ৳1,260 − ৳300 = ৳960.
    const over = await refundPost(
      post(agent.cookie, { ...body, amountPaisa: 96_001, idempotencyKey: key() }),
      params(orderId),
    );
    expect(over.status).toBe(400);
    expect((await read(over)).error.details.refundablePaisa).toBe(96_000);

    expect(
      (await completePost(post(agent.cookie, { reference: "CASH-0001" }), params(refund.id))).status,
    ).toBe(200);
    expect((await db.select().from(refunds).where(eq(refunds.id, refund.id)))[0]).toMatchObject({
      status: "succeeded",
      providerRefundId: "CASH-0001",
    });
    expect((await paymentOf(orderId)).status).toBe("partially_refunded");
    expect((await orderRow(orderId)).status).toBe("delivered");
    expect(await db.$count(outboxEvents, eq(outboxEvents.aggregateId, orderId))).toBeGreaterThan(0);
    expect(
      (await completePost(post(agent.cookie, { reference: "CASH-0001" }), params(refund.id))).status,
    ).toBe(409);
  });

  it("needs a second person's approval above ৳1,000 and closes the order's refund step", async () => {
    const orderId = await paidOrder("cancelled");
    const { refund } = await read(
      await refundPost(
        post(manager.cookie, {
          amountPaisa: 126_000,
          reason: "Cancelled after payment",
          idempotencyKey: key(),
        }),
        params(orderId),
      ),
    );
    expect(refund).toMatchObject({ status: "requested", requiresApproval: true });
    expect((await orderRow(orderId)).status).toBe("refund_pending");

    expect(
      (await completePost(post(manager.cookie, { reference: "CASH-0002" }), params(refund.id))).status,
    ).toBe(409);
    expect((await approvePost(post(agent.cookie), params(refund.id))).status).toBe(403);
    expect((await approvePost(post(manager.cookie), params(refund.id))).status).toBe(403); // own request
    expect((await approvePost(post(manager2.cookie), params(refund.id))).status).toBe(200);
    expect(
      (await completePost(post(manager.cookie, { reference: "CASH-0002" }), params(refund.id))).status,
    ).toBe(200);
    expect((await paymentOf(orderId)).status).toBe("refunded");
    expect((await orderRow(orderId)).status).toBe("refunded");

    const list = await read(
      await refundsGet(new Request(`${ORIGIN}/x?orderId=${orderId}`, { headers: { cookie: agent.cookie } })),
    );
    expect(list.items).toHaveLength(1);
  });

  it("can reject a request, and never fakes a gateway refund", async () => {
    const orderId = await paidOrder("delivered");
    const { refund } = await read(
      await refundPost(
        post(agent.cookie, { amountPaisa: 110_000, reason: "Customer complaint", idempotencyKey: key() }),
        params(orderId),
      ),
    );
    expect(
      (await rejectPost(post(manager.cookie, { reason: "Photos show no damage" }), params(refund.id))).status,
    ).toBe(200);
    expect((await approvePost(post(manager2.cookie), params(refund.id))).status).toBe(409);

    // A bKash payment can only be refunded through bKash, which is not connected yet.
    await db.update(payments).set({ provider: "bkash" }).where(eq(payments.orderId, orderId));
    const { refund: online } = await read(
      await refundPost(
        post(agent.cookie, { amountPaisa: 5_000, reason: "Missing item", idempotencyKey: key() }),
        params(orderId),
      ),
    );
    const res = await completePost(post(agent.cookie, { reference: "TRX-1" }), params(online.id));
    expect(res.status).toBe(503);
    expect((await db.select().from(refunds).where(eq(refunds.id, online.id)))[0].status).toBe("requested");
  });
});
