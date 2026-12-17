import { sql } from "drizzle-orm";
import { type AnyPgColumn, check, index, integer, jsonb, pgTable, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, paisa, tz } from "./_shared";
import { users } from "./identity";
import { serviceZones } from "./zones";

/*
 * Financial & operational configuration.
 *
 * Every rule table is a list of VERSIONS. A version is valid for [effective_from, effective_to).
 * Rules:
 *  - Versions are never edited or deleted (trigger). The only allowed change is setting or
 *    moving effective_to while it is still in the future (closing the version when a newer
 *    one takes over, or cancelling a scheduled one).
 *  - Two versions of the same scope never overlap in time (exclusion constraint).
 *  - The table itself is the change history: previous value = the version it supersedes.
 *  - Orders, refunds and rider earnings store the id of the version they used plus a copy
 *    of the values, so later changes never recalculate history.
 */

const versionColumns = () => ({
  effectiveFrom: tz("effective_from").notNull(),
  /** Null = open-ended (current or latest scheduled version). */
  effectiveTo: tz("effective_to"),
  reason: text("reason").notNull(),
  createdBy: uuid("created_by").references(() => users.id, { onDelete: "restrict" }),
  createdAt: createdAt(),
});

const versionChecks = (t: { effectiveFrom: AnyPgColumn; effectiveTo: AnyPgColumn }, name: string) =>
  check(`${name}_window`, sql`${t.effectiveTo} is null or ${t.effectiveTo} >= ${t.effectiveFrom}`);

/** Delivery charges and order limits per zone. */
export const zonePricingRules = pgTable(
  "zone_pricing_rules",
  {
    id: id(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "restrict" }),
    supersedesId: uuid("supersedes_id").references((): AnyPgColumn => zonePricingRules.id, {
      onDelete: "restrict",
    }),
    deliveryFeePaisa: paisa("delivery_fee_paisa").notNull(),
    /** Items subtotal at or above which delivery is free. Null = never free. */
    freeDeliveryMinSubtotalPaisa: paisa("free_delivery_min_subtotal_paisa"),
    /** Items subtotal below which the small-order fee applies. Null = no small-order fee. */
    smallOrderBelowSubtotalPaisa: paisa("small_order_below_subtotal_paisa"),
    smallOrderFeePaisa: paisa("small_order_fee_paisa").notNull().default(0),
    /** Orders below this items subtotal cannot be placed. 0 = no minimum. */
    minOrderSubtotalPaisa: paisa("min_order_subtotal_paisa").notNull().default(0),
    /** Highest order total payable by cash on delivery. Null = no limit. */
    codMaxOrderTotalPaisa: paisa("cod_max_order_total_paisa"),
    ...versionColumns(),
  },
  (t) => [
    index("zone_pricing_rules_zone_from_idx").on(t.zoneId, t.effectiveFrom.desc()),
    versionChecks(t, "zone_pricing_rules"),
    check(
      "zone_pricing_rules_amounts",
      sql`${t.deliveryFeePaisa} >= 0 and ${t.smallOrderFeePaisa} >= 0 and ${t.minOrderSubtotalPaisa} >= 0
        and (${t.freeDeliveryMinSubtotalPaisa} is null or ${t.freeDeliveryMinSubtotalPaisa} >= 0)
        and (${t.smallOrderBelowSubtotalPaisa} is null or ${t.smallOrderBelowSubtotalPaisa} > 0)
        and (${t.codMaxOrderTotalPaisa} is null or ${t.codMaxOrderTotalPaisa} > 0)`,
    ),
  ],
);

/** A peak-hour window in Asia/Dhaka local time. */
export type PeakWindow = {
  days: ("mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun")[];
  start: string; // "HH:MM"
  end: string; // "HH:MM", exclusive
};

/** How a rider is paid per completed delivery. zone_id null = applies to every zone. */
export const riderPayRules = pgTable(
  "rider_pay_rules",
  {
    id: id(),
    zoneId: uuid("zone_id").references(() => serviceZones.id, { onDelete: "restrict" }),
    supersedesId: uuid("supersedes_id").references((): AnyPgColumn => riderPayRules.id, {
      onDelete: "restrict",
    }),
    basePerDeliveryPaisa: paisa("base_per_delivery_paisa").notNull(),
    /** Distance included in the base payment, in metres. */
    distanceIncludedM: integer("distance_included_m").notNull().default(0),
    /** Allowance per started kilometre beyond the included distance. */
    distanceRatePerKmPaisa: paisa("distance_rate_per_km_paisa").notNull().default(0),
    peakWindows: jsonb("peak_windows").$type<PeakWindow[]>().notNull().default([]),
    peakBonusPaisa: paisa("peak_bonus_paisa").notNull().default(0),
    ...versionColumns(),
  },
  (t) => [
    index("rider_pay_rules_zone_from_idx").on(t.zoneId, t.effectiveFrom.desc()),
    versionChecks(t, "rider_pay_rules"),
    check(
      "rider_pay_rules_amounts",
      sql`${t.basePerDeliveryPaisa} >= 0 and ${t.distanceIncludedM} >= 0
        and ${t.distanceRatePerKmPaisa} >= 0 and ${t.peakBonusPaisa} >= 0`,
    ),
  ],
);

/** Refunds above the threshold need an ops_manager (or super_admin) approval. */
export const refundPolicies = pgTable(
  "refund_policies",
  {
    id: id(),
    supersedesId: uuid("supersedes_id").references((): AnyPgColumn => refundPolicies.id, {
      onDelete: "restrict",
    }),
    approvalThresholdPaisa: paisa("approval_threshold_paisa").notNull(),
    ...versionColumns(),
  },
  (t) => [
    index("refund_policies_from_idx").on(t.effectiveFrom.desc()),
    versionChecks(t, "refund_policies"),
    check("refund_policies_threshold", sql`${t.approvalThresholdPaisa} >= 0`),
  ],
);
