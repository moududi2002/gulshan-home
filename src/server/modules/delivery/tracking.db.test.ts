import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as locationPost } from "@/app/api/v1/rider/assignments/[id]/location/route";
import { GET as trackingGet } from "@/app/api/v1/me/orders/[id]/tracking/route";
import { loadPrincipal } from "../../auth/authorize";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession, getSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  addresses,
  categories,
  deliveryAssignments,
  deliveryPersonnel,
  deliveryTracking,
  notifications,
  orders,
  outboxEvents,
  products,
  productVariants,
  roles,
  serviceZones,
  staffZones,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { resetServerEnvCache } from "../../env";
import type { EmailSender } from "../../integrations/smtp";
import { deliverQueuedEmail } from "../../notify/email";
import { confirmEmail, makeEmailToken, requestEmailVerification } from "../../notify/email-verification";
import { runTick } from "../../worker/jobs";
import { setCartItem } from "../cart/cart.service";
import { placeOrder } from "../orders/checkout.service";
import { getSlots } from "../zones/zones.service";
import { getCustomerTracking, getOpsTracking, pruneTracking, recordRiderLocation } from "./tracking.service";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";
const meta = { ip: "10.7.0.1", userAgent: "vitest", requestId: "t" };
// The customer's pin and a rider point about 1.6 km away.
const HOME = { lat: 23.7946, lng: 90.4143 };
const AWAY = { lat: 23.7808, lng: 90.4168 };

let banani: string;
let variant: string;

async function user(role: string, surface: Surface, zones: string[] = []) {
  const [u] = await db.insert(users).values({ phone: testPhone() }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  for (const z of zones) await db.insert(staffZones).values({ userId: u.id, zoneId: z });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  const principal = await loadPrincipal(db, (await getSession(db, s.token, surface))!);
  return { userId: u.id, cookie: `${SESSION_COOKIE}=${s.token}`, principal };
}

/** A COD order with a pinned address; `status` and an assignment are set directly (test shortcut). */
async function orderOnTheWay(status: "out_for_delivery" | "picked_up" | "packed" = "out_for_delivery") {
  const customer = await user("customer", "shop");
  const rider = await user("rider", "rider", [banani]);
  await db.insert(deliveryPersonnel).values({ userId: rider.userId, status: "on_task" });
  const [a] = await db
    .insert(addresses)
    .values({
      userId: customer.userId,
      zoneId: banani,
      recipientName: "N",
      recipientPhone: testPhone(),
      road: "R",
      house: "H",
      ...HOME,
    })
    .returning();
  await setCartItem(db, { userId: customer.userId }, { variantId: variant, quantity: 1 });
  const slotId = (await getSlots(db, "BANANI")).find((s) => s.available)!.id;
  const { order } = await placeOrder(
    db,
    customer.userId,
    {
      addressId: a.id,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "cod",
      expectedTotalPaisa: 30_000 + 6_000 + 3_000,
      idempotencyKey: randomUUID(),
      customerNote: null,
      couponCode: null,
    },
    meta,
  );
  await db.update(orders).set({ status }).where(eq(orders.id, order.id));
  const [as] = await db
    .insert(deliveryAssignments)
    .values({
      orderId: order.id,
      riderId: rider.userId,
      status: status === "packed" ? "accepted" : status,
      assignedBy: rider.userId,
    })
    .returning();
  return { customer, rider, orderId: order.id, orderNo: order.orderNo, assignmentId: as.id };
}

const req = (method: string, cookie: string, body?: unknown) =>
  new Request(`${ORIGIN}/x`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: banani }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "kitchen-essentials"));
  const [p] = await db
    .insert(products)
    .values({
      categoryId: cat.id,
      slug: "tracking-test-item",
      nameEn: "Tracking Test Item",
      nameBn: "পরীক্ষা",
    })
    .returning();
  [{ id: variant }] = await db
    .insert(productVariants)
    .values({ productId: p.id, sku: "TRK-1", label: "1 pc", netQty: 1, unit: "pc", pricePaisa: 30_000 })
    .returning();
  const [s] = await db
    .insert(stores)
    .values({ zoneId: banani, slug: "trk-store", name: "TRK", addressText: "Road 4", status: "active" })
    .returning();
  await db
    .insert(storeOffers)
    .values({ storeId: s.id, variantId: variant, costPricePaisa: 20_000, stockQty: 500 });
});
afterAll(async () => {
  delete process.env.STAFF_ALERT_EMAIL;
  resetServerEnvCache();
  await pool.end();
  await closeDb();
});

describe("live delivery tracking", () => {
  it("the rider's phone reports positions, at most one per interval", async () => {
    const o = await orderOnTheWay();
    const res = await locationPost(
      req("POST", o.rider.cookie, { ...AWAY, accuracyM: 12 }),
      params(o.assignmentId),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ stored: true, nextInSeconds: 15 });
    // A second report straight away is accepted but not stored.
    const again = await recordRiderLocation(db, o.rider.principal, o.assignmentId, AWAY);
    expect(again.stored).toBe(false);
    // A vague fix is ignored.
    const later = new Date(Date.now() + 60_000);
    expect(
      (await recordRiderLocation(db, o.rider.principal, o.assignmentId, { ...AWAY, accuracyM: 5_000 }, later))
        .stored,
    ).toBe(false);
    expect(await db.$count(deliveryTracking, eq(deliveryTracking.assignmentId, o.assignmentId))).toBe(1);
  });

  it("only the assigned rider, and only while carrying the bags", async () => {
    const o = await orderOnTheWay();
    const other = await user("rider", "rider", [banani]);
    expect((await locationPost(req("POST", other.cookie, AWAY), params(o.assignmentId))).status).toBe(404);
    expect((await locationPost(req("POST", o.customer.cookie, AWAY), params(o.assignmentId))).status).toBe(
      401,
    );
    const early = await orderOnTheWay("packed");
    const r = await locationPost(req("POST", early.rider.cookie, AWAY), params(early.assignmentId));
    expect(r.status).toBe(409);
    expect(
      (await locationPost(req("POST", o.rider.cookie, { lat: 123, lng: 0 }), params(o.assignmentId))).status,
    ).toBe(400);
  });

  it("the customer sees the latest point and distance only while the order is on the way", async () => {
    const o = await orderOnTheWay();
    expect(await getCustomerTracking(db, o.customer.userId, o.orderId)).toEqual({
      live: false,
      reason: "no_position_yet",
    });
    const t0 = new Date();
    await recordRiderLocation(db, o.rider.principal, o.assignmentId, { ...AWAY, accuracyM: 10 }, t0);
    const res = await trackingGet(req("GET", o.customer.cookie), params(o.orderId));
    const { tracking } = (await res.json()) as { tracking: Record<string, unknown> };
    expect(tracking).toMatchObject({ live: true, lat: AWAY.lat, lng: AWAY.lng, destination: HOME });
    expect(tracking.distanceM).toBeGreaterThan(1_500);
    expect(tracking.distanceM).toBeLessThan(1_700);

    // Old point: shown as last seen, not live.
    const stale = await getCustomerTracking(
      db,
      o.customer.userId,
      o.orderId,
      new Date(t0.getTime() + 10 * 60_000),
    );
    expect(stale).toMatchObject({ live: false, ageSeconds: 600 });

    // Someone else's order: not found. Before or after the trip: nothing.
    const stranger = await user("customer", "shop");
    expect((await trackingGet(req("GET", stranger.cookie), params(o.orderId))).status).toBe(404);
    await db.update(orders).set({ status: "delivered" }).where(eq(orders.id, o.orderId));
    expect(await getCustomerTracking(db, o.customer.userId, o.orderId)).toEqual({
      live: false,
      reason: "not_on_the_way",
    });
  });

  it("ops see the rider's last position; old positions are deleted after the retention period", async () => {
    const o = await orderOnTheWay();
    await recordRiderLocation(db, o.rider.principal, o.assignmentId, AWAY);
    expect(await getOpsTracking(db, o.orderId)).toMatchObject({ lat: AWAY.lat, live: true });

    await db
      .update(deliveryAssignments)
      .set({ status: "cancelled" })
      .where(eq(deliveryAssignments.id, o.assignmentId));
    expect(await pruneTracking(db, new Date(Date.now() + 86_400_000))).toBe(0); // kept for 7 days
    expect(await pruneTracking(db, new Date(Date.now() + 8 * 86_400_000))).toBeGreaterThanOrEqual(1);
    expect(await db.$count(deliveryTracking, eq(deliveryTracking.assignmentId, o.assignmentId))).toBe(0);
  });
});

describe("email", () => {
  function fakeMailbox() {
    const sent: { to: string; subject: string }[] = [];
    const sender: EmailSender = {
      async send(m) {
        sent.push({ to: m.to, subject: m.subject });
        return { providerMessageId: `<m${sent.length}@test>` };
      },
    };
    return { sent, sender };
  }
  const sendAll = async (sender: EmailSender | null) => {
    for (let i = 0; i < 10; i++) {
      const r = await deliverQueuedEmail(db, sender, new Date(Date.now() + 1000));
      if (r.sent + r.failed + r.retried === 0) break;
    }
  };

  it("adds an email only through a link made for the same account", async () => {
    const a = await user("customer", "shop");
    const b = await user("customer", "shop");
    const email = `nadia-${randomUUID().slice(0, 8)}@example.com`;
    await requestEmailVerification(db, a.userId, `  ${email.toUpperCase()} `);
    const [q] = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.channel, "email"), eq(notifications.recipient, email)));
    expect(q).toMatchObject({ templateKey: "verify_email", status: "queued" });
    const token = new URL(String(q.payload.link)).searchParams.get("token")!;
    // Nothing is stored before the click.
    expect((await db.select().from(users).where(eq(users.id, a.userId)))[0].email).toBeNull();
    // Another account cannot use the link.
    await expect(confirmEmail(db, b.userId, token)).rejects.toMatchObject({ code: "invalid_or_expired" });
    expect(await confirmEmail(db, a.userId, token)).toEqual({ email });
    // The same address cannot be claimed by a second account.
    await expect(confirmEmail(db, b.userId, makeEmailToken(b.userId, email))).rejects.toMatchObject({
      code: "conflict",
    });
  });

  it("sends receipts only to a confirmed address, and staff alerts when configured", async () => {
    const mailbox = fakeMailbox();
    const o = await orderOnTheWay();
    const email = `rcpt-${randomUUID().slice(0, 8)}@example.com`;
    await confirmEmail(db, o.customer.userId, makeEmailToken(o.customer.userId, email));
    const noEmail = await orderOnTheWay();

    process.env.STAFF_ALERT_EMAIL = "ops@gulshanhome.test";
    resetServerEnvCache();
    await db.insert(outboxEvents).values({
      eventType: "payment.captured_after_close",
      aggregateType: "order",
      aggregateId: o.orderId,
      payload: { orderId: o.orderId, status: "payment_failed" },
    });
    for (let i = 0; i < 20; i++) {
      const pending = await db.$count(
        outboxEvents,
        and(eq(outboxEvents.aggregateId, o.orderId), eq(outboxEvents.status, "pending")),
      );
      if (pending === 0) break;
      await runTick(db, new Date(), { sms: null, paystation: null, email: null });
    }
    const mine = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.channel, "email"), eq(notifications.recipient, email)));
    expect(mine.map((n) => n.templateKey)).toContain("order_receipt");
    const receipt = mine.find((n) => n.templateKey === "order_receipt")!;
    expect(receipt.payload).toMatchObject({ orderNo: o.orderNo, totals: { grandTotalPaisa: 39_000 } });
    // runTick ran with no mailbox: recorded as not sent, never pretended.
    expect(receipt).toMatchObject({ status: "failed", lastError: "email_not_configured" });
    expect(
      await db.$count(
        notifications,
        and(eq(notifications.channel, "email"), eq(notifications.userId, noEmail.customer.userId)),
      ),
    ).toBe(0);
    const alert = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.recipient, "ops@gulshanhome.test"),
          eq(notifications.templateKey, "staff_alert"),
        ),
      );
    expect(alert).toHaveLength(1);

    // With a mailbox, queued mail goes out once.
    await requestEmailVerification(
      db,
      noEmail.customer.userId,
      `later-${randomUUID().slice(0, 8)}@example.com`,
    );
    await sendAll(mailbox.sender);
    expect(mailbox.sent.some((m) => m.subject === "Confirm your email for Gulshan Home")).toBe(true);
    const count = mailbox.sent.length;
    await sendAll(mailbox.sender);
    expect(mailbox.sent).toHaveLength(count);
  });
});
