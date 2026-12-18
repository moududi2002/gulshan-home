import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, paisa, timestamps, tz } from "./_shared";
import { productVariants, products, storeOffers } from "./catalog";
import {
  deliveryType,
  fulfilmentStatus,
  orderStatus,
  paymentMethod,
  soldBy,
  sourcingStatus,
  substitutionPreference,
  substitutionStatus,
} from "./enums";
import { users } from "./identity";
import { zonePricingRules } from "./finance";
import { coupons } from "./promotions";
import { stores } from "./stores";
import { addresses, deliverySlots, serviceZones } from "./zones";

/** Address as it was when the order was placed. Later address edits never change past orders. */
export type AddressSnapshot = {
  recipientName: string;
  recipientPhone: string;
  zoneCode: string;
  road: string;
  house: string;
  flat?: string | null;
  floor?: string | null;
  landmark?: string | null;
  deliveryNote?: string | null;
  lat?: number | null;
  lng?: number | null;
};

/**
 * Everything needed to explain an order's price later, frozen at checkout:
 * the configuration versions used, their values and the computed breakdown.
 */
export type PricingSnapshot = {
  version: 1;
  computedAt: string;
  zonePricingRule: {
    id: string;
    deliveryFeePaisa: number;
    freeDeliveryMinSubtotalPaisa: number | null;
    smallOrderBelowSubtotalPaisa: number | null;
    smallOrderFeePaisa: number;
    minOrderSubtotalPaisa: number;
    codMaxOrderTotalPaisa: number | null;
  };
  breakdown: {
    itemsSubtotalPaisa: number;
    discountPaisa: number;
    deliveryFeePaisa: number;
    deliveryFeeWaived: boolean;
    smallOrderFeePaisa: number;
    vatPaisa: number;
    roundingPaisa: number;
    grandTotalPaisa: number;
  };
  coupon?: {
    id: string;
    code: string;
    type?: "flat" | "percent" | "free_delivery";
    discountPaisa: number;
  } | null;
};

/**
 * Orders. Status changes only through the order state machine service, which writes
 * order_status_history and an outbox event in the same transaction.
 * Totals are server-computed snapshots and must add up (CHECK orders_total_identity).
 */
export const orders = pgTable(
  "orders",
  {
    id: id(),
    /** Human reference like GH-261217-0042. Display only; never enough to grant access. */
    orderNo: text("order_no").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "restrict" }),
    addressId: uuid("address_id").references(() => addresses.id, { onDelete: "set null" }),
    addressSnapshot: jsonb("address_snapshot").$type<AddressSnapshot>().notNull(),
    deliveryType: deliveryType("delivery_type").notNull(),
    slotId: uuid("slot_id").references(() => deliverySlots.id, { onDelete: "set null" }),
    slotStartsAt: tz("slot_starts_at"),
    slotEndsAt: tz("slot_ends_at"),
    status: orderStatus("status").notNull(),
    paymentMethod: paymentMethod("payment_method").notNull(),
    subtotalPaisa: paisa("subtotal_paisa").notNull(),
    discountPaisa: paisa("discount_paisa").notNull().default(0),
    deliveryFeePaisa: paisa("delivery_fee_paisa").notNull().default(0),
    smallOrderFeePaisa: paisa("small_order_fee_paisa").notNull().default(0),
    /** VAT line kept for invoices; rate to be confirmed with the accountant (PRD Q14). */
    vatPaisa: paisa("vat_paisa").notNull().default(0),
    /** COD rounding to whole taka, stored explicitly (can be negative). */
    roundingPaisa: paisa("rounding_paisa").notNull().default(0),
    grandTotalPaisa: paisa("grand_total_paisa").notNull(),
    couponId: uuid("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    /** Pricing rule version used at checkout. Immutable (trigger). */
    zonePricingRuleId: uuid("zone_pricing_rule_id")
      .notNull()
      .references(() => zonePricingRules.id, { onDelete: "restrict" }),
    /** Frozen pricing configuration + breakdown at checkout. Immutable (trigger). */
    pricingSnapshot: jsonb("pricing_snapshot").$type<PricingSnapshot>().notNull(),
    customerNote: text("customer_note"),
    idempotencyKey: text("idempotency_key").notNull(),
    /** Deadline for the customer to approve a price increase or substitution. */
    approvalExpiresAt: tz("approval_expires_at"),
    cancelReason: text("cancel_reason"),
    placedAt: tz("placed_at").notNull().defaultNow(),
    confirmedAt: tz("confirmed_at"),
    deliveredAt: tz("delivered_at"),
    cancelledAt: tz("cancelled_at"),
    /** Optimistic-lock counter, bumped on every status change. */
    version: integer("version").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("orders_order_no_uq").on(t.orderNo),
    uniqueIndex("orders_idempotency_key_uq").on(t.idempotencyKey),
    index("orders_user_placed_idx").on(t.userId, t.placedAt.desc()),
    index("orders_status_slot_idx").on(t.status, t.slotStartsAt),
    index("orders_zone_status_idx").on(t.zoneId, t.status),
    check(
      "orders_amounts_nonneg",
      sql`${t.subtotalPaisa} >= 0 and ${t.discountPaisa} >= 0 and ${t.deliveryFeePaisa} >= 0
        and ${t.smallOrderFeePaisa} >= 0 and ${t.vatPaisa} >= 0 and ${t.grandTotalPaisa} >= 0
        and ${t.discountPaisa} <= ${t.subtotalPaisa} + ${t.deliveryFeePaisa} + ${t.smallOrderFeePaisa}`,
    ),
    check(
      "orders_total_identity",
      sql`${t.grandTotalPaisa} = ${t.subtotalPaisa} - ${t.discountPaisa} + ${t.deliveryFeePaisa}
        + ${t.smallOrderFeePaisa} + ${t.vatPaisa} + ${t.roundingPaisa}`,
    ),
    check(
      "orders_slot_consistency",
      sql`(${t.deliveryType} = 'asap') or (${t.slotStartsAt} is not null and ${t.slotEndsAt} > ${t.slotStartsAt})`,
    ),
  ],
);

/** Daily counter behind order_no (GH-YYMMDD-NNNN), incremented atomically with an upsert. */
export const orderNumberCounters = pgTable("order_number_counters", {
  day: date("day", { mode: "string" }).primaryKey(),
  lastValue: integer("last_value").notNull().default(0),
});

/** One store's part of an order: what to pick and pack there. */
export const sourcingRequests = pgTable(
  "sourcing_requests",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "restrict" }),
    status: sourcingStatus("status").notNull().default("pending"),
    slaDueAt: tz("sla_due_at"),
    acceptedAt: tz("accepted_at"),
    readyAt: tz("ready_at"),
    pickedUpAt: tz("picked_up_at"),
    bagCount: integer("bag_count"),
    note: text("note"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("sourcing_requests_order_store_uq").on(t.orderId, t.storeId),
    index("sourcing_requests_store_status_idx").on(t.storeId, t.status),
  ],
);

/** Immutable snapshot of what was ordered, plus fulfilment state per line. */
export const orderItems = pgTable(
  "order_items",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "restrict" }),
    variantId: uuid("variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    storeId: uuid("store_id").references(() => stores.id, { onDelete: "restrict" }),
    storeOfferId: uuid("store_offer_id").references(() => storeOffers.id, {
      onDelete: "set null",
    }),
    sourcingRequestId: uuid("sourcing_request_id").references(() => sourcingRequests.id, {
      onDelete: "set null",
    }),
    /** Set when this line was added as an accepted substitute for another line. */
    substitutesItemId: uuid("substitutes_item_id").references((): AnyPgColumn => orderItems.id, {
      onDelete: "restrict",
    }),
    nameSnapshot: text("name_snapshot").notNull(),
    variantLabelSnapshot: text("variant_label_snapshot").notNull(),
    skuSnapshot: text("sku_snapshot").notNull(),
    soldBy: soldBy("sold_by").notNull(),
    unitPricePaisa: paisa("unit_price_paisa").notNull(),
    quantity: integer("quantity").notNull(),
    estimatedWeightG: integer("estimated_weight_g"),
    finalWeightG: integer("final_weight_g"),
    lineTotalPaisa: paisa("line_total_paisa").notNull(),
    /** Cost snapshot for margin reports. Never shown to customers. */
    costPricePaisa: paisa("cost_price_paisa"),
    fulfilmentStatus: fulfilmentStatus("fulfilment_status").notNull().default("pending"),
    substitutionPreference: substitutionPreference("substitution_preference").notNull().default("best_match"),
    /** The customer's chosen replacement when the preference is "specific_item". */
    substituteVariantId: uuid("substitute_variant_id").references(() => productVariants.id, {
      onDelete: "set null",
    }),
    needsCustomerApproval: boolean("needs_customer_approval").notNull().default(false),
    ...timestamps(),
  },
  (t) => [
    index("order_items_order_idx").on(t.orderId),
    index("order_items_store_status_idx").on(t.storeId, t.fulfilmentStatus),
    check("order_items_quantity", sql`${t.quantity} between 1 and 999`),
    check(
      "order_items_amounts",
      sql`${t.unitPricePaisa} >= 0 and ${t.lineTotalPaisa} >= 0 and (${t.costPricePaisa} is null or ${t.costPricePaisa} >= 0)`,
    ),
    check(
      "order_items_weights",
      sql`(${t.estimatedWeightG} is null or ${t.estimatedWeightG} > 0) and (${t.finalWeightG} is null or ${t.finalWeightG} > 0)`,
    ),
  ],
);

/** Append-only log of every order status change (enforced by a trigger). */
export const orderStatusHistory = pgTable(
  "order_status_history",
  {
    id: id(),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    fromStatus: orderStatus("from_status"),
    toStatus: orderStatus("to_status").notNull(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    /** Role the actor acted as, or "system" for workers and webhooks. */
    actorRole: text("actor_role").notNull(),
    reason: text("reason"),
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("order_status_history_order_idx").on(t.orderId, t.createdAt)],
);

/** A proposed replacement (or price change) for a line that the store could not supply as ordered. */
export const productSubstitutions = pgTable(
  "product_substitutions",
  {
    id: id(),
    orderItemId: uuid("order_item_id")
      .notNull()
      .references(() => orderItems.id, { onDelete: "restrict" }),
    originalVariantId: uuid("original_variant_id")
      .notNull()
      .references(() => productVariants.id, { onDelete: "restrict" }),
    /** Null when the proposal is only a price change on the same item. */
    replacementVariantId: uuid("replacement_variant_id").references(() => productVariants.id, {
      onDelete: "restrict",
    }),
    replacementQuantity: integer("replacement_quantity"),
    replacementUnitPricePaisa: paisa("replacement_unit_price_paisa"),
    /** New line total minus old line total; positive = more expensive for the customer. */
    priceDiffPaisa: paisa("price_diff_paisa").notNull(),
    requiresApproval: boolean("requires_approval").notNull(),
    status: substitutionStatus("status").notNull().default("proposed"),
    proposedBy: uuid("proposed_by").references(() => users.id, { onDelete: "set null" }),
    decidedBy: uuid("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: tz("decided_at"),
    expiresAt: tz("expires_at"),
    note: text("note"),
    ...timestamps(),
  },
  (t) => [
    index("product_substitutions_item_idx").on(t.orderItemId),
    index("product_substitutions_open_expiry_idx")
      .on(t.expiresAt)
      .where(sql`${t.status} = 'proposed'`),
    uniqueIndex("product_substitutions_one_open_uq")
      .on(t.orderItemId)
      .where(sql`${t.status} = 'proposed'`),
    check(
      "product_substitutions_replacement",
      sql`${t.replacementQuantity} is null or ${t.replacementQuantity} >= 1`,
    ),
  ],
);

export const couponRedemptions = pgTable(
  "coupon_redemptions",
  {
    id: id(),
    couponId: uuid("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "restrict" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    orderId: uuid("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "restrict" }),
    discountPaisa: paisa("discount_paisa").notNull(),
    /** Set when the order is cancelled, so the use no longer counts toward limits. */
    voidedAt: tz("voided_at"),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("coupon_redemptions_order_uq").on(t.orderId),
    index("coupon_redemptions_coupon_user_idx").on(t.couponId, t.userId),
    check("coupon_redemptions_discount", sql`${t.discountPaisa} >= 0`),
  ],
);
