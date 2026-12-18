import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as returnGet } from "@/app/api/v1/payments/paystation/return/route";
import type { Principal } from "../../auth/authorize";
import { closeDb } from "../../db/client";
import {
  addresses,
  auditLogs,
  categories,
  notifications,
  orders,
  outboxEvents,
  paymentEvents,
  payments,
  products,
  productVariants,
  roles,
  serviceZones,
  storeOffers,
  stores,
  userRoles,
  users,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { resetServerEnvCache } from "../../env";
import { isAppError } from "../../http/errors";
import type { PaystationStatus } from "../../integrations/paystation";
import { runTick } from "../../worker/jobs";
import { setCartItem } from "../cart/cart.service";
import { placeOrder } from "../orders/checkout.service";
import { expireUnpaidOrders } from "../orders/transition.service";
import { completeOrderRefund, createOrderRefund } from "../refunds/refunds.service";
import { getSlots } from "../zones/zones.service";
import {
  handlePaystationIpn,
  type PaystationGateway,
  startPaystationPayment,
  verifyOrderPayment,
} from "./paystation.service";

const { db, pool } = openTestDb();
const meta = { ip: "10.6.0.1", userAgent: "vitest", requestId: "t" };
const ENV_KEYS = [
  "PAYSTATION_MODE",
  "PAYSTATION_MERCHANT_ID",
  "PAYSTATION_PASSWORD",
  "PAYSTATION_DEFAULT_EMAIL",
];

let variant: string; // ৳140.50: with ৳60 delivery and ৳30 small-order fee = ৳230.50 → ৳231 online
let banani: string;

/** Stands in for PayStation: records page requests and answers status calls from a table. */
function fakeGateway() {
  const statuses = new Map<string, PaystationStatus>();
  const initiated: Parameters<PaystationGateway["initiate"]>[0][] = [];
  const gateway: PaystationGateway = {
    async initiate(input) {
      initiated.push(input);
      return { paymentUrl: `https://sandbox.paystation.com.bd/checkout/${input.invoiceNumber}` };
    },
    async status(invoice) {
      return (
        statuses.get(invoice) ?? {
          found: false,
          trxStatus: null,
          trxId: null,
          invoiceNumber: invoice,
          paidPaisa: null,
          paymentMethod: null,
          safeRaw: {},
        }
      );
    },
  };
  const set = (invoice: string, trxStatus: string, paidPaisa = 23_100) =>
    statuses.set(invoice, {
      found: true,
      trxStatus,
      trxId: `TRX-${invoice}`,
      invoiceNumber: invoice,
      paidPaisa,
      paymentMethod: "bKash",
      safeRaw: { status_code: "200" },
    });
  return { gateway, initiated, set };
}

async function newOrder() {
  const [u] = await db.insert(users).values({ phone: testPhone(), name: "Nadia" }).returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, "customer"));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const [a] = await db
    .insert(addresses)
    .values({
      userId: u.id,
      zoneId: banani,
      recipientName: "Nadia",
      recipientPhone: u.phone,
      road: "Road 2",
      house: "H 9",
    })
    .returning();
  await setCartItem(db, { userId: u.id }, { variantId: variant, quantity: 1 });
  const slotId = (await getSlots(db, "BANANI")).find((s) => s.available)!.id;
  const { order } = await placeOrder(
    db,
    u.id,
    {
      addressId: a.id,
      deliveryType: "scheduled",
      slotId,
      paymentMethod: "paystation",
      expectedTotalPaisa: 23_100,
      idempotencyKey: randomUUID(),
      customerNote: null,
      couponCode: null,
    },
    meta,
  );
  return { userId: u.id, phone: u.phone, order };
}

const orderRow = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0];
const paymentOf = async (orderId: string) =>
  (await db.select().from(payments).where(eq(payments.orderId, orderId)))[0];
const events = (orderId: string, type: string) =>
  db.$count(outboxEvents, and(eq(outboxEvents.aggregateId, orderId), eq(outboxEvents.eventType, type)));

beforeAll(async () => {
  process.env.PAYSTATION_MODE = "sandbox";
  process.env.PAYSTATION_MERCHANT_ID = "TEST-MERCHANT";
  process.env.PAYSTATION_PASSWORD = "test-password";
  process.env.PAYSTATION_DEFAULT_EMAIL = "orders@gulshanhome.test";
  resetServerEnvCache();
  await seedReferenceData(db);
  const [cat] = await db.select().from(categories).where(eq(categories.slug, "kitchen-essentials"));
  const [p] = await db
    .insert(products)
    .values({
      categoryId: cat.id,
      slug: "paystation-test-item",
      nameEn: "Paystation Test Item",
      nameBn: "পরীক্ষা",
    })
    .returning();
  [{ id: variant }] = await db
    .insert(productVariants)
    .values({ productId: p.id, sku: "PS-DAL", label: "1 kg", netQty: 1, unit: "kg", pricePaisa: 14_050 })
    .returning();
  [{ id: banani }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  const [s] = await db
    .insert(stores)
    .values({ zoneId: banani, slug: "ps-store", name: "PS Store", addressText: "Road 3", status: "active" })
    .returning();
  await db
    .insert(storeOffers)
    .values({ storeId: s.id, variantId: variant, costPricePaisa: 12_000, stockQty: 500 });
});
afterAll(async () => {
  for (const k of ENV_KEYS) delete process.env[k];
  resetServerEnvCache();
  await pool.end();
  await closeDb();
});

describe("PayStation payments", () => {
  it("creates an unpaid order charged in whole taka", async () => {
    const { order } = await newOrder();
    expect(order).toMatchObject({
      status: "pending_payment",
      paymentMethod: "paystation",
      grandTotalPaisa: 23_100,
    });
    expect((await orderRow(order.id)).roundingPaisa).toBe(50);
    expect(await paymentOf(order.id)).toMatchObject({
      provider: "paystation",
      status: "initiated",
      amountPaisa: 23_100,
    });
  });

  it("opens a payment page once per try and only for the order's owner", async () => {
    const { userId, phone, order } = await newOrder();
    const gw = fakeGateway();
    const first = await startPaystationPayment(db, gw.gateway, userId, order.id);
    expect(first.paymentUrl).toBe(`https://sandbox.paystation.com.bd/checkout/${order.orderNo}-P1`);
    expect(gw.initiated[0]).toMatchObject({
      invoiceNumber: `${order.orderNo}-P1`,
      amountPaisa: 23_100,
      payWithCharge: false,
      reference: order.orderNo,
      customerName: "Nadia",
      customerPhone: `0${phone.slice(4)}`,
      customerEmail: "orders@gulshanhome.test",
    });
    expect(gw.initiated[0].callbackUrl).toBe(
      `https://gulshanhome.test/api/v1/payments/paystation/return?order=${order.id}`,
    );
    // A second click reopens the same page instead of asking PayStation again.
    expect((await startPaystationPayment(db, gw.gateway, userId, order.id)).paymentUrl).toBe(
      first.paymentUrl,
    );
    expect(gw.initiated).toHaveLength(1);
    expect(await paymentOf(order.id)).toMatchObject({
      status: "pending",
      providerPaymentId: `${order.orderNo}-P1`,
    });

    const other = await newOrder();
    const err = await startPaystationPayment(db, gw.gateway, other.userId, order.id).catch((e) => e);
    expect(isAppError(err) && err.code).toBe("not_found");
    const off = await startPaystationPayment(db, null, userId, order.id).catch((e) => e);
    expect(isAppError(off) && off.status).toBe(503);
  });

  it("never trusts the IPN or the return URL: only PayStation's status API moves the order", async () => {
    const { userId, order } = await newOrder();
    const gw = fakeGateway();
    await startPaystationPayment(db, gw.gateway, userId, order.id);
    const invoice = `${order.orderNo}-P1`;

    // A forged "Success" IPN while PayStation knows nothing of a payment.
    const forged = { invoice_number: invoice, trx_status: "Success", trx_id: "FAKE", trx_amount: 231 };
    expect(await handlePaystationIpn(db, gw.gateway, forged)).toEqual({
      httpStatus: 200,
      outcome: "pending",
    });
    expect((await orderRow(order.id)).status).toBe("pending_payment");
    const p0 = await paymentOf(order.id);
    expect(await db.$count(paymentEvents, eq(paymentEvents.paymentId, p0.id))).toBe(1);

    // PayStation reports a different amount: held for ops, never placed.
    gw.set(invoice, "success", 10_000);
    expect(await verifyOrderPayment(db, gw.gateway, order.id)).toBe("amount_mismatch");
    expect((await orderRow(order.id)).status).toBe("pending_payment");
    expect((await paymentOf(order.id)).failureReason).toMatch(/^amount_mismatch/);
    expect(await events(order.id, "payment.amount_mismatch")).toBe(1);
  });

  it("places the order exactly once when PayStation confirms the payment", async () => {
    const { userId, order } = await newOrder();
    const gw = fakeGateway();
    await startPaystationPayment(db, gw.gateway, userId, order.id);
    const invoice = `${order.orderNo}-P1`;
    gw.set(invoice, "success");

    const ipn = { invoice_number: invoice, trx_status: "Success", trx_id: `TRX-${invoice}`, trx_amount: 231 };
    expect(await handlePaystationIpn(db, gw.gateway, ipn)).toEqual({ httpStatus: 200, outcome: "paid" });
    expect((await orderRow(order.id)).status).toBe("placed");
    const p = await paymentOf(order.id);
    expect(p).toMatchObject({
      status: "succeeded",
      providerTrxId: `TRX-${invoice}`,
      providerPaymentId: invoice,
    });
    expect(p.verifiedAt).not.toBeNull();

    // The same IPN again, the browser return and the worker: nothing happens twice.
    expect(await handlePaystationIpn(db, gw.gateway, ipn)).toEqual({
      httpStatus: 200,
      outcome: "already_paid",
    });
    expect(await verifyOrderPayment(db, gw.gateway, order.id)).toBe("already_paid");
    expect(await db.$count(paymentEvents, eq(paymentEvents.paymentId, p.id))).toBe(1);
    expect(await events(order.id, "payment.succeeded")).toBe(1);
    expect(
      await db.$count(auditLogs, and(eq(auditLogs.targetId, p.id), eq(auditLogs.action, "payment.verified"))),
    ).toBe(1);
  });

  it("lets the customer try again after a failed payment, and accepts an older page paid later", async () => {
    const { userId, order } = await newOrder();
    const gw = fakeGateway();
    await startPaystationPayment(db, gw.gateway, userId, order.id);
    gw.set(`${order.orderNo}-P1`, "failed");
    expect(await verifyOrderPayment(db, gw.gateway, order.id)).toBe("failed");
    expect((await orderRow(order.id)).status).toBe("pending_payment");

    const retry = await startPaystationPayment(db, gw.gateway, userId, order.id);
    expect(retry.paymentUrl).toContain(`${order.orderNo}-P2`);
    gw.set(`${order.orderNo}-P1`, "success"); // the first page went through after all
    expect(await verifyOrderPayment(db, gw.gateway, order.id)).toBe("paid");
    expect((await paymentOf(order.id)).providerPaymentId).toBe(`${order.orderNo}-P1`);
  });

  it("the worker catches a payment whose IPN was lost, before the unpaid timeout", async () => {
    const { userId, order } = await newOrder();
    const gw = fakeGateway();
    await startPaystationPayment(db, gw.gateway, userId, order.id);
    gw.set(`${order.orderNo}-P1`, "success");
    const muchLater = new Date(Date.now() + 3 * 3600_000);
    const tick = await runTick(db, muchLater, { sms: null, paystation: gw.gateway });
    expect(tick.reconciledPayments).toMatchObject({ paid: expect.any(Number) });
    expect((await orderRow(order.id)).status).not.toBe("payment_failed");
    expect(["placed", "confirmed"]).toContain((await orderRow(order.id)).status);
  });

  it("money that arrives after the order timed out is recorded and refunded by hand with a reference", async () => {
    const { userId, order } = await newOrder();
    const gw = fakeGateway();
    await startPaystationPayment(db, gw.gateway, userId, order.id);
    await expireUnpaidOrders(db, new Date(Date.now() + 3 * 3600_000));
    expect((await orderRow(order.id)).status).toBe("payment_failed");
    expect((await paymentOf(order.id)).status).toBe("cancelled");

    const invoice = `${order.orderNo}-P1`;
    gw.set(invoice, "success");
    const ipn = { invoice_number: invoice, trx_status: "Success", trx_id: `TRX-${invoice}`, trx_amount: 231 };
    expect((await handlePaystationIpn(db, gw.gateway, ipn)).outcome).toBe("paid_after_close");
    expect((await orderRow(order.id)).status).toBe("payment_failed");
    expect((await paymentOf(order.id)).status).toBe("succeeded");
    expect(await events(order.id, "payment.captured_after_close")).toBe(1);

    // Ops refunds it from the PayStation panel and records the reference here.
    const [opsUser] = await db.insert(users).values({ phone: testPhone() }).returning();
    const principal: Principal = {
      userId: opsUser.id,
      sessionId: randomUUID(),
      surface: "ops",
      roles: ["ops_manager"],
      zoneIds: [banani],
      storeIds: [],
      mfaVerified: true,
    };
    const refund = await createOrderRefund(db, { principal }, order.id, {
      amountPaisa: 23_100,
      reason: "Paid after the order timed out",
      idempotencyKey: randomUUID(),
    });
    // ৳231 is under the approval threshold, so it can be completed straight away.
    await completeOrderRefund(db, { principal }, refund.id, { reference: "PS-REFUND-778" });
    expect((await paymentOf(order.id)).status).toBe("refunded");
  });

  it("queues the payment SMS once the worker handles the event", async () => {
    const { userId, order, phone } = await newOrder();
    const gw = fakeGateway();
    await startPaystationPayment(db, gw.gateway, userId, order.id);
    gw.set(`${order.orderNo}-P1`, "success");
    expect(await verifyOrderPayment(db, gw.gateway, order.id)).toBe("paid");
    // Other files leave events behind; run passes until ours is handled.
    for (let i = 0; i < 20 && (await events(order.id, "payment.succeeded")) > 0; i++) {
      const [ev] = await db
        .select({ status: outboxEvents.status })
        .from(outboxEvents)
        .where(and(eq(outboxEvents.aggregateId, order.id), eq(outboxEvents.eventType, "payment.succeeded")));
      if (ev.status === "done") break;
      await runTick(db, new Date(), { sms: null, paystation: null });
    }
    const sms = await db
      .select()
      .from(notifications)
      .where(and(eq(notifications.channel, "sms"), eq(notifications.recipient, phone)));
    expect(sms.map((n) => n.templateKey)).toEqual(["payment_received"]);
    // No gateway configured in this test: recorded as not sent, never pretended.
    expect(sms[0]).toMatchObject({ status: "failed", lastError: "sms_not_configured" });
  });

  it("the return URL redirects to the order without trusting its query string", async () => {
    const res = await returnGet(
      new Request(
        "https://gulshanhome.test/api/v1/payments/paystation/return?order=not-a-uuid&status=Success",
      ),
    );
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("https://gulshanhome.test/account/orders");
  });
});
