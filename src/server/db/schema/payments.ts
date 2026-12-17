import { sql } from "drizzle-orm";
import { boolean, check, index, jsonb, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, paisa, timestamps, tz } from "./_shared";
import { paymentMethod, paymentStatus, refundStatus } from "./enums";
import { refundPolicies } from "./finance";
import { users } from "./identity";
import { orders } from "./orders";

/**
 * One payment attempt for an order. An order is paid only after server-to-server
 * verification with the gateway sets status = succeeded (verified_at not null).
 * Raw gateway responses are stored with secrets stripped.
 */
export const payments = pgTable(
  "payments",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    provider: paymentMethod("provider").notNull(),
    amountPaisa: paisa("amount_paisa").notNull(),
    currency: text("currency").notNull().default("BDT"),
    status: paymentStatus("status").notNull().default("initiated"),
    /** Gateway's payment id (bKash paymentID, Nagad payment ref, SSLCommerz val_id). */
    providerPaymentId: text("provider_payment_id"),
    /** Gateway's customer-facing transaction id (e.g. bKash trxID). */
    providerTrxId: text("provider_trx_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    rawResponse: jsonb("raw_response").$type<Record<string, unknown>>(),
    verifiedAt: tz("verified_at"),
    failureReason: text("failure_reason"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("payments_idempotency_key_uq").on(t.idempotencyKey),
    uniqueIndex("payments_provider_payment_id_uq")
      .on(t.provider, t.providerPaymentId)
      .where(sql`${t.providerPaymentId} is not null`),
    index("payments_order_idx").on(t.orderId),
    index("payments_pending_idx")
      .on(t.createdAt)
      .where(sql`${t.status} in ('initiated', 'pending')`),
    check("payments_amount_pos", sql`${t.amountPaisa} > 0`),
    check("payments_currency", sql`${t.currency} = 'BDT'`),
    check(
      "payments_succeeded_verified",
      sql`${t.status} not in ('succeeded', 'refunded', 'partially_refunded') or ${t.provider} = 'cod' or ${t.verifiedAt} is not null`,
    ),
  ],
);

/** Every webhook / IPN / return call received. Dedupes replays by payload hash. */
export const paymentEvents = pgTable(
  "payment_events",
  {
    id: id(),
    paymentId: uuid("payment_id").references(() => payments.id, { onDelete: "restrict" }),
    provider: paymentMethod("provider").notNull(),
    eventType: text("event_type").notNull(),
    payloadHash: text("payload_hash").notNull(),
    /** Payload with secrets and personal data removed. */
    payload: jsonb("payload").$type<Record<string, unknown>>(),
    signatureValid: boolean("signature_valid"),
    receivedAt: createdAt(),
    processedAt: tz("processed_at"),
  },
  (t) => [
    uniqueIndex("payment_events_dedupe_uq").on(t.provider, t.payloadHash),
    index("payment_events_payment_idx").on(t.paymentId),
  ],
);

/**
 * Refunds go back to the original payment method. Partial refunds are allowed;
 * the trigger `refunds_within_captured` keeps the sum of active refunds <= payment amount.
 */
export const refunds = pgTable(
  "refunds",
  {
    id: id(),
    paymentId: uuid("payment_id")
      .notNull()
      .references(() => payments.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    amountPaisa: paisa("amount_paisa").notNull(),
    reason: text("reason").notNull(),
    status: refundStatus("status").notNull().default("requested"),
    providerRefundId: text("provider_refund_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    /** Refund policy version and threshold that applied when the refund was requested. */
    refundPolicyId: uuid("refund_policy_id")
      .notNull()
      .references(() => refundPolicies.id, { onDelete: "restrict" }),
    approvalThresholdPaisa: paisa("approval_threshold_paisa").notNull(),
    requiresApproval: boolean("requires_approval").notNull(),
    requestedBy: uuid("requested_by").references(() => users.id, { onDelete: "set null" }),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    approvedAt: tz("approved_at"),
    completedAt: tz("completed_at"),
    failureReason: text("failure_reason"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("refunds_idempotency_key_uq").on(t.idempotencyKey),
    index("refunds_payment_idx").on(t.paymentId),
    index("refunds_order_idx").on(t.orderId),
    check("refunds_amount_pos", sql`${t.amountPaisa} > 0`),
    check(
      "refunds_requires_approval_consistent",
      sql`${t.requiresApproval} = (${t.amountPaisa} > ${t.approvalThresholdPaisa})`,
    ),
    check(
      "refunds_approved_before_processing",
      sql`not ${t.requiresApproval} or ${t.status} in ('requested', 'rejected')
        or (${t.approvedBy} is not null and ${t.approvedAt} is not null)`,
    ),
  ],
);
