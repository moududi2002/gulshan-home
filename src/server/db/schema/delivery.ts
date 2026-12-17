import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, paisa, timestamps, tz } from "./_shared";
import {
  assignmentStatus,
  codStatus,
  deliveryFailureReason,
  deliveryProofType,
  riderEarningStatus,
  riderStatus,
  vehicleType,
} from "./enums";
import { riderPayRules } from "./finance";
import { users } from "./identity";
import { orders } from "./orders";

/** Gulshan Home's own riders. Zones they cover are in staff_zones. */
export const deliveryPersonnel = pgTable(
  "delivery_personnel",
  {
    userId: uuid("user_id")
      .primaryKey()
      .references(() => users.id, { onDelete: "restrict" }),
    vehicleType: vehicleType("vehicle_type").notNull().default("motorbike"),
    status: riderStatus("status").notNull().default("offline"),
    /** Hash of the registered device id (riders log in from one bound device). */
    deviceIdHash: text("device_id_hash"),
    ...timestamps(),
  },
  (t) => [index("delivery_personnel_status_idx").on(t.status)],
);

/**
 * One delivery attempt of an order by a rider. A re-attempt after a failure is a new row
 * with attempt_no + 1. At most one active assignment per order.
 */
export const deliveryAssignments = pgTable(
  "delivery_assignments",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    riderId: uuid("rider_id")
      .notNull()
      .references(() => deliveryPersonnel.userId, { onDelete: "restrict" }),
    attemptNo: integer("attempt_no").notNull().default(1),
    status: assignmentStatus("status").notNull().default("assigned"),
    assignedBy: uuid("assigned_by").references(() => users.id, { onDelete: "set null" }),
    assignedAt: tz("assigned_at").notNull().defaultNow(),
    acceptedAt: tz("accepted_at"),
    pickedUpAt: tz("picked_up_at"),
    outForDeliveryAt: tz("out_for_delivery_at"),
    deliveredAt: tz("delivered_at"),
    failedAt: tz("failed_at"),
    failureReason: deliveryFailureReason("failure_reason"),
    failureNote: text("failure_note"),
    proofType: deliveryProofType("proof_type"),
    /** Object-storage key of the proof photo (private bucket). */
    proofRef: text("proof_ref"),
    /** 4-digit delivery OTP, stored only as a hash. Never shown to riders or ops. */
    deliveryOtpHash: text("delivery_otp_hash"),
    otpAttempts: integer("otp_attempts").notNull().default(0),
    /** Route distance for the distance allowance, recorded at delivery. */
    distanceM: integer("distance_m"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("delivery_assignments_order_attempt_uq").on(t.orderId, t.attemptNo),
    uniqueIndex("delivery_assignments_one_active_uq")
      .on(t.orderId)
      .where(sql`${t.status} in ('assigned', 'accepted', 'picked_up', 'out_for_delivery')`),
    index("delivery_assignments_rider_status_idx").on(t.riderId, t.status),
    check("delivery_assignments_attempt", sql`${t.attemptNo} >= 1`),
    check(
      "delivery_assignments_failed_reason",
      sql`${t.status} <> 'failed' or ${t.failureReason} is not null`,
    ),
    check(
      "delivery_assignments_delivered_proof",
      sql`${t.status} <> 'delivered' or ${t.proofType} is not null`,
    ),
  ],
);

/** Rider location pings, recorded only while on an active delivery. */
export const deliveryTracking = pgTable(
  "delivery_tracking",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => deliveryAssignments.id, { onDelete: "cascade" }),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    accuracyM: integer("accuracy_m"),
    recordedAt: tz("recorded_at").notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index("delivery_tracking_assignment_idx").on(t.assignmentId, t.recordedAt.desc()),
    check("delivery_tracking_lat_lng", sql`${t.lat} between -90 and 90 and ${t.lng} between -180 and 180`),
  ],
);

/** Cash collected by a rider for a COD order, reconciled by an ops manager at shift end. */
export const codCollections = pgTable(
  "cod_collections",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => deliveryAssignments.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    riderId: uuid("rider_id")
      .notNull()
      .references(() => deliveryPersonnel.userId, { onDelete: "restrict" }),
    expectedPaisa: paisa("expected_paisa").notNull(),
    collectedPaisa: paisa("collected_paisa").notNull(),
    status: codStatus("status").notNull().default("collected"),
    collectedAt: tz("collected_at").notNull().defaultNow(),
    reconciledBy: uuid("reconciled_by").references(() => users.id, { onDelete: "set null" }),
    reconciledAt: tz("reconciled_at"),
    discrepancyReason: text("discrepancy_reason"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("cod_collections_assignment_uq").on(t.assignmentId),
    index("cod_collections_rider_status_idx").on(t.riderId, t.status),
    check("cod_collections_amounts", sql`${t.expectedPaisa} >= 0 and ${t.collectedPaisa} >= 0`),
    check(
      "cod_collections_discrepancy_reason",
      sql`${t.status} <> 'reconciled' or ${t.collectedPaisa} = ${t.expectedPaisa} or ${t.discrepancyReason} is not null`,
    ),
    check(
      "cod_collections_reconciled_by",
      sql`${t.status} <> 'reconciled' or (${t.reconciledBy} is not null and ${t.reconciledAt} is not null)`,
    ),
  ],
);

/**
 * Rider pay for one completed delivery assignment, with the rule version that priced it.
 * Created only for delivered assignments (checked by trigger); never for cancelled ones.
 */
export const riderEarnings = pgTable(
  "rider_earnings",
  {
    id: id(),
    assignmentId: uuid("assignment_id")
      .notNull()
      .references(() => deliveryAssignments.id, { onDelete: "restrict" }),
    riderId: uuid("rider_id")
      .notNull()
      .references(() => deliveryPersonnel.userId, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    payRuleId: uuid("pay_rule_id")
      .notNull()
      .references(() => riderPayRules.id, { onDelete: "restrict" }),
    distanceM: integer("distance_m"),
    basePaisa: paisa("base_paisa").notNull(),
    distancePaisa: paisa("distance_paisa").notNull().default(0),
    peakPaisa: paisa("peak_paisa").notNull().default(0),
    bonusPaisa: paisa("bonus_paisa").notNull().default(0),
    totalPaisa: paisa("total_paisa").notNull(),
    status: riderEarningStatus("status").notNull().default("pending"),
    /** Inputs and rule values used, for transparency in the rider app and disputes. */
    breakdown: jsonb("breakdown").$type<Record<string, unknown>>().notNull(),
    approvedBy: uuid("approved_by").references(() => users.id, { onDelete: "set null" }),
    paidAt: tz("paid_at"),
    voidReason: text("void_reason"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("rider_earnings_assignment_uq").on(t.assignmentId),
    index("rider_earnings_rider_created_idx").on(t.riderId, t.createdAt.desc()),
    check(
      "rider_earnings_total",
      sql`${t.totalPaisa} = ${t.basePaisa} + ${t.distancePaisa} + ${t.peakPaisa} + ${t.bonusPaisa}`,
    ),
    check(
      "rider_earnings_nonneg",
      sql`${t.basePaisa} >= 0 and ${t.distancePaisa} >= 0 and ${t.peakPaisa} >= 0 and ${t.bonusPaisa} >= 0`,
    ),
    check("rider_earnings_void_reason", sql`${t.status} <> 'voided' or ${t.voidReason} is not null`),
  ],
);
