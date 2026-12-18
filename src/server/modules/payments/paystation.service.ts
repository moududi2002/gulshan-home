import { and, desc, eq, inArray, lt, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { sha256 } from "../../auth/crypto";
import type { Database } from "../../db/client";
import { orders, outboxEvents, paymentEvents, payments, users } from "../../db/schema";
import { serverEnv } from "../../env";
import { AppError } from "../../http/errors";
import {
  type PaystationConfig,
  PaystationError,
  type PaystationStatus,
  paystationInitiate,
  paystationStatus,
} from "../../integrations/paystation";
import { transitionOrder } from "../orders/transition.service";
import { getSetting } from "../settings/settings.service";

/**
 * PayStation online payment (ADR 0020).
 *
 * 1. Checkout creates the order in `pending_payment` with a payment row (`initiated`).
 * 2. `startPaystationPayment` asks PayStation for a checkout page. Each try gets its own
 *    invoice number (`<orderNo>-P<n>`), kept on the payment row, so a retry never collides.
 * 3. The customer pays on PayStation's page; PayStation sends the browser back to our return
 *    URL and (for successful payments) an IPN to our server.
 * 4. Neither is signed, so neither is trusted. `verifyPaystationPayment` asks PayStation's
 *    transaction-status API, checks invoice, status and amount, and only then marks the payment
 *    succeeded and moves the order to `placed` — once, however many times it is called.
 * 5. The worker re-checks open payments (lost IPN) and times out unpaid orders.
 */

export interface PaystationGateway {
  initiate: (input: Parameters<typeof paystationInitiate>[1]) => Promise<{ paymentUrl: string }>;
  status: (invoiceNumber: string) => Promise<PaystationStatus>;
}

/** The configured gateway, or null when PayStation is not set up (the method is then not offered). */
export function getPaystationGateway(): PaystationGateway | null {
  const env = serverEnv();
  if (!env.PAYSTATION_MODE) return null;
  const config: PaystationConfig = {
    mode: env.PAYSTATION_MODE,
    merchantId: env.PAYSTATION_MERCHANT_ID!,
    password: env.PAYSTATION_PASSWORD!,
  };
  return {
    initiate: (input) => paystationInitiate(config, input),
    status: (invoice) => paystationStatus(config, invoice),
  };
}

type PaymentRow = typeof payments.$inferSelect;
type Raw = { invoices?: string[]; paymentUrl?: string | null; paymentUrlAt?: string; lastStatus?: unknown };
/** A payment page is reopened for this long; after that a new try (new invoice) starts. */
const REUSE_PAGE_MS = 10 * 60_000;

const CAPTURED = new Set(["succeeded", "refunded", "partially_refunded"]);
const rawOf = (p: PaymentRow): Raw => (p.rawResponse ?? {}) as Raw;

/** +8801712345678 → 01712345678 (PayStation's form expects the local format). */
const localPhone = (e164: string) => (e164.startsWith("+880") ? `0${e164.slice(4)}` : e164);

async function latestPaystationPayment(db: Database, orderId: string) {
  const [p] = await db
    .select()
    .from(payments)
    .where(and(eq(payments.orderId, orderId), eq(payments.provider, "paystation")))
    .orderBy(desc(payments.createdAt))
    .limit(1);
  return p ?? null;
}

export async function startPaystationPayment(
  db: Database,
  gateway: PaystationGateway | null,
  userId: string,
  orderId: string,
  now = new Date(),
): Promise<{ paymentUrl: string }> {
  if (!gateway) {
    throw new AppError("service_unavailable", "Online payment is not available right now.", undefined, {
      reason: "gateway_not_configured",
    });
  }
  const env = serverEnv();
  const [row] = await db
    .select({ order: orders, phone: users.phone, name: users.name, email: users.email })
    .from(orders)
    .innerJoin(users, eq(users.id, orders.userId))
    .where(and(eq(orders.id, orderId), eq(orders.userId, userId)));
  if (!row) throw new AppError("not_found", "Order not found.");
  const { order } = row;
  if (order.paymentMethod !== "paystation")
    throw new AppError("bad_request", "This order is not paid online.");
  if (order.status !== "pending_payment")
    throw new AppError("conflict", "This order is not waiting for payment.", undefined, {
      reason: "not_pending_payment",
      status: order.status,
    });

  // Reserve an invoice number under a row lock, so two clicks never send the same one.
  const claim = await db.transaction(async (tx) => {
    const [p] = await tx
      .select()
      .from(payments)
      .where(
        and(
          eq(payments.orderId, orderId),
          eq(payments.provider, "paystation"),
          inArray(payments.status, ["initiated", "pending"]),
        ),
      )
      .orderBy(desc(payments.createdAt))
      .limit(1)
      .for("update");
    if (!p) throw new AppError("conflict", "This order has no open payment.");
    const raw = rawOf(p);
    const fresh = raw.paymentUrlAt && now.getTime() - Date.parse(raw.paymentUrlAt) < REUSE_PAGE_MS;
    if (raw.paymentUrl && fresh) return { reuse: raw.paymentUrl, payment: p, invoice: null };
    const invoices = raw.invoices ?? [];
    const invoice = `${order.orderNo}-P${invoices.length + 1}`;
    await tx
      .update(payments)
      .set({
        status: "pending",
        providerPaymentId: invoice,
        rawResponse: { ...raw, invoices: [...invoices, invoice], paymentUrl: null },
      })
      .where(eq(payments.id, p.id));
    return { reuse: null, payment: p, invoice };
  });
  if (claim.reuse) return { paymentUrl: claim.reuse };

  const { gatewayChargePaidBy } = await getSetting(db, "payments");
  const callback = new URL("/api/v1/payments/paystation/return", env.NEXT_PUBLIC_SITE_URL);
  callback.searchParams.set("order", order.id);
  let paymentUrl: string;
  try {
    ({ paymentUrl } = await gateway.initiate({
      invoiceNumber: claim.invoice!,
      amountPaisa: claim.payment.amountPaisa,
      payWithCharge: gatewayChargePaidBy === "customer",
      reference: order.orderNo,
      customerName: row.name ?? order.addressSnapshot.recipientName,
      customerPhone: localPhone(row.phone),
      customerEmail: row.email ?? env.PAYSTATION_DEFAULT_EMAIL!,
      callbackUrl: callback.toString(),
    }));
  } catch (err) {
    if (err instanceof PaystationError) {
      console.error(`[paystation] initiate ${claim.invoice}: ${err.message}`);
      throw new AppError("service_unavailable", "Could not open the payment page. Please try again.", 30);
    }
    throw err;
  }
  // Keep the page so a second click (or a reload) reopens it instead of starting over.
  await db
    .update(payments)
    .set({
      rawResponse: sql`${payments.rawResponse} || ${JSON.stringify({ paymentUrl, paymentUrlAt: now.toISOString() })}::jsonb`,
    })
    .where(and(eq(payments.id, claim.payment.id), eq(payments.status, "pending")));
  return { paymentUrl };
}

export type VerifyOutcome =
  | "paid" // verified now: payment succeeded, order placed
  | "already_paid" // verified earlier
  | "paid_after_close" // money arrived for an order that was already cancelled or timed out
  | "amount_mismatch" // gateway reports a different amount: held for ops, order not moved
  | "failed" // the latest try failed; the customer may try again
  | "pending"; // nothing final yet

/**
 * Confirms a PayStation payment with the gateway and applies the result exactly once.
 * Safe to call from the return URL, the IPN and the worker at the same time.
 */
export async function verifyPaystationPayment(
  db: Database,
  gateway: PaystationGateway,
  paymentId: string,
  source: "return" | "ipn" | "reconcile",
  now = new Date(),
): Promise<VerifyOutcome> {
  const [p] = await db.select().from(payments).where(eq(payments.id, paymentId));
  if (!p || p.provider !== "paystation") throw new AppError("not_found", "Payment not found.");
  if (CAPTURED.has(p.status)) return "already_paid";
  const invoices = rawOf(p).invoices ?? [];
  if (invoices.length === 0) return "pending";

  // Newest try first; an older page may still have been paid.
  let success: PaystationStatus | null = null;
  let latest: PaystationStatus | null = null;
  for (const inv of [...invoices].reverse()) {
    const s = await gateway.status(inv);
    latest ??= s;
    if (s.found && s.trxStatus === "success" && s.invoiceNumber === inv) {
      success = s;
      break;
    }
  }

  if (!success) {
    if (latest?.trxStatus === "failed") {
      // Let the customer try again with a fresh invoice; the order times out if they don't.
      await db
        .update(payments)
        .set({
          failureReason: "gateway_reported_failed",
          rawResponse: { ...rawOf(p), paymentUrl: null, lastStatus: latest.safeRaw },
        })
        .where(and(eq(payments.id, p.id), inArray(payments.status, ["initiated", "pending"])));
      return "failed";
    }
    return "pending";
  }

  const { gatewayChargePaidBy } = await getSetting(db, "payments");
  const amountOk =
    success.paidPaisa !== null &&
    (gatewayChargePaidBy === "customer"
      ? success.paidPaisa >= p.amountPaisa
      : success.paidPaisa === p.amountPaisa);

  return db.transaction(async (tx) => {
    const [locked] = await tx.select().from(payments).where(eq(payments.id, p.id)).for("update");
    if (CAPTURED.has(locked.status)) return "already_paid" as const;
    const [order] = await tx.select().from(orders).where(eq(orders.id, locked.orderId)).for("update");
    const audit = (action: string, after: Record<string, unknown>) =>
      writeAudit(tx, {
        action,
        actorUserId: null,
        actorRole: "system",
        targetType: "payment",
        targetId: locked.id,
        after: { orderId: order.id, orderNo: order.orderNo, source, ...after },
      });

    if (!amountOk) {
      await tx
        .update(payments)
        .set({
          failureReason: `amount_mismatch: gateway ${success.paidPaisa ?? "?"} vs ${locked.amountPaisa} paisa`,
          rawResponse: { ...rawOf(locked), lastStatus: success.safeRaw },
        })
        .where(eq(payments.id, locked.id));
      await tx.insert(outboxEvents).values({
        eventType: "payment.amount_mismatch",
        aggregateType: "order",
        aggregateId: order.id,
        payload: { orderId: order.id, paymentId: locked.id, gatewayPaisa: success.paidPaisa },
      });
      await audit("payment.amount_mismatch", {
        gatewayPaisa: success.paidPaisa,
        expectedPaisa: locked.amountPaisa,
      });
      return "amount_mismatch" as const;
    }

    await tx
      .update(payments)
      .set({
        status: "succeeded",
        verifiedAt: now,
        providerPaymentId: success.invoiceNumber,
        providerTrxId: success.trxId,
        failureReason: null,
        rawResponse: { ...rawOf(locked), paymentUrl: null, lastStatus: success.safeRaw },
      })
      .where(eq(payments.id, locked.id));

    const open = order.status === "pending_payment";
    if (open) {
      await transitionOrder(
        tx,
        { kind: "system", label: "payment_verified" },
        order.id,
        { to: "placed", reason: `paystation ${success.trxId ?? ""}`.trim() },
        undefined,
        now,
      );
    } else {
      // Cancelled or timed out before the money arrived: it must go back to the customer.
      await tx.insert(outboxEvents).values({
        eventType: "payment.captured_after_close",
        aggregateType: "order",
        aggregateId: order.id,
        payload: {
          orderId: order.id,
          paymentId: locked.id,
          amountPaisa: locked.amountPaisa,
          status: order.status,
        },
      });
    }
    await tx.insert(outboxEvents).values({
      eventType: "payment.succeeded",
      aggregateType: "order",
      aggregateId: order.id,
      payload: {
        orderId: order.id,
        paymentId: locked.id,
        amountPaisa: locked.amountPaisa,
        orderPlaced: open,
      },
    });
    await audit(open ? "payment.verified" : "payment.captured_after_close", {
      trxId: success.trxId,
      amountPaisa: locked.amountPaisa,
      method: success.paymentMethod,
    });
    return open ? ("paid" as const) : ("paid_after_close" as const);
  });
}

/** Return URL: verify the order's latest PayStation payment. Never trusts the query string. */
export async function verifyOrderPayment(
  db: Database,
  gateway: PaystationGateway | null,
  orderId: string,
  now = new Date(),
): Promise<VerifyOutcome> {
  if (!gateway) return "pending";
  const p = await latestPaystationPayment(db, orderId);
  if (!p) return "pending";
  return verifyPaystationPayment(db, gateway, p.id, "return", now);
}

/**
 * IPN: record the call (deduped by payload hash), find the payment by invoice number and
 * verify it with the gateway. Answers whether PayStation should send it again.
 */
export async function handlePaystationIpn(
  db: Database,
  gateway: PaystationGateway | null,
  body: Record<string, unknown>,
  now = new Date(),
): Promise<{ httpStatus: number; outcome: VerifyOutcome | "unknown_invoice" | "not_configured" }> {
  if (!gateway) return { httpStatus: 503, outcome: "not_configured" };
  const invoice = typeof body.invoice_number === "string" ? body.invoice_number.slice(0, 100) : null;
  const [p] = invoice
    ? await db
        .select()
        .from(payments)
        .where(
          and(eq(payments.provider, "paystation"), sql`${payments.rawResponse} -> 'invoices' ? ${invoice}`),
        )
        .limit(1)
    : [];
  const safe = {
    invoice_number: invoice,
    trx_status: typeof body.trx_status === "string" ? body.trx_status.slice(0, 40) : null,
    trx_id: typeof body.trx_id === "string" ? body.trx_id.slice(0, 100) : null,
    trx_amount: body.trx_amount ?? null,
  };
  const [event] = await db
    .insert(paymentEvents)
    .values({
      paymentId: p?.id ?? null,
      provider: "paystation",
      eventType: "ipn",
      payloadHash: sha256(JSON.stringify(body)),
      payload: safe,
      // PayStation does not sign IPNs; the payment is confirmed through its status API instead.
      signatureValid: null,
    })
    .onConflictDoNothing()
    .returning({ id: paymentEvents.id });
  if (!p) return { httpStatus: 200, outcome: "unknown_invoice" };
  try {
    const outcome = await verifyPaystationPayment(db, gateway, p.id, "ipn", now);
    if (event) await db.update(paymentEvents).set({ processedAt: now }).where(eq(paymentEvents.id, event.id));
    return { httpStatus: 200, outcome };
  } catch (err) {
    if (err instanceof PaystationError && err.retryable) return { httpStatus: 503, outcome: "pending" };
    throw err;
  }
}

/**
 * Worker: re-checks PayStation payments still open on unpaid orders (an IPN can be lost),
 * oldest first. Runs before the unpaid-order timeout so a paid order is never timed out.
 */
export async function reconcilePaystationPayments(
  db: Database,
  gateway: PaystationGateway | null,
  now = new Date(),
  limit = 20,
): Promise<{ checked: number; paid: number }> {
  if (!gateway) return { checked: 0, paid: 0 };
  const open = await db
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(orders, eq(orders.id, payments.orderId))
    .where(
      and(
        eq(payments.provider, "paystation"),
        eq(payments.status, "pending"),
        eq(orders.status, "pending_payment"),
        lt(payments.updatedAt, new Date(now.getTime() - 60_000)),
      ),
    )
    .orderBy(payments.createdAt)
    .limit(limit);
  let paid = 0;
  for (const { id } of open) {
    try {
      const r = await verifyPaystationPayment(db, gateway, id, "reconcile", now);
      if (r === "paid" || r === "paid_after_close") paid++;
    } catch (err) {
      if (!(err instanceof PaystationError || err instanceof AppError)) throw err;
    }
  }
  return { checked: open.length, paid };
}
