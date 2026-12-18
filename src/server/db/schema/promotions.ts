import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { id, paisa, timestamps, tz } from "./_shared";
import { categories, productVariants } from "./catalog";
import { couponType, promotionType } from "./enums";
import { users } from "./identity";
import { serviceZones } from "./zones";

/** Product-level promotions (sale price or percent off) on variants or whole categories. */
export const promotions = pgTable(
  "promotions",
  {
    id: id(),
    name: text("name").notNull(),
    type: promotionType("type").notNull(),
    /** sale_price: unused. percent_off: basis points (1000 = 10%). */
    percentBps: integer("percent_bps"),
    startsAt: tz("starts_at").notNull(),
    endsAt: tz("ends_at").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    check("promotions_window", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "promotions_value",
      sql`(${t.type} = 'percent_off' and ${t.percentBps} between 1 and 9000) or (${t.type} = 'sale_price' and ${t.percentBps} is null)`,
    ),
    index("promotions_active_window_idx")
      .on(t.startsAt, t.endsAt)
      .where(sql`${t.isActive}`),
  ],
);

/** Targets of a promotion: one variant (with optional sale price) or one category. */
export const promotionTargets = pgTable(
  "promotion_targets",
  {
    id: id(),
    promotionId: uuid("promotion_id")
      .notNull()
      .references(() => promotions.id, { onDelete: "cascade" }),
    variantId: uuid("variant_id").references(() => productVariants.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id").references(() => categories.id, { onDelete: "cascade" }),
    salePricePaisa: paisa("sale_price_paisa"),
  },
  (t) => [
    check("promotion_targets_one", sql`num_nonnulls(${t.variantId}, ${t.categoryId}) = 1`),
    check(
      "promotion_targets_sale_price",
      sql`${t.salePricePaisa} is null or (${t.salePricePaisa} > 0 and ${t.variantId} is not null)`,
    ),
    index("promotion_targets_variant_idx").on(t.variantId),
    index("promotion_targets_category_idx").on(t.categoryId),
  ],
);

export const coupons = pgTable(
  "coupons",
  {
    id: id(),
    /** Stored upper-case; unique case-insensitively. */
    code: text("code").notNull(),
    description: text("description"),
    type: couponType("type").notNull(),
    amountPaisa: paisa("amount_paisa"),
    percentBps: integer("percent_bps"),
    maxDiscountPaisa: paisa("max_discount_paisa"),
    minOrderPaisa: paisa("min_order_paisa").notNull().default(0),
    usageLimitTotal: integer("usage_limit_total"),
    usageLimitPerUser: integer("usage_limit_per_user").notNull().default(1),
    firstOrderOnly: boolean("first_order_only").notNull().default(false),
    /** Listed on the public Offers page. Off by default: a code can stay private (sent by SMS, etc.). */
    showOnOffers: boolean("show_on_offers").notNull().default(false),
    startsAt: tz("starts_at").notNull(),
    endsAt: tz("ends_at").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdBy: uuid("created_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("coupons_code_upper_uq").on(sql`upper(${t.code})`),
    check("coupons_window", sql`${t.endsAt} > ${t.startsAt}`),
    check(
      "coupons_value",
      sql`(${t.type} = 'flat' and ${t.amountPaisa} > 0 and ${t.percentBps} is null)
        or (${t.type} = 'percent' and ${t.percentBps} between 1 and 10000 and ${t.amountPaisa} is null)
        or (${t.type} = 'free_delivery' and ${t.amountPaisa} is null and ${t.percentBps} is null)`,
    ),
    check(
      "coupons_limits",
      sql`${t.usageLimitPerUser} >= 1 and (${t.usageLimitTotal} is null or ${t.usageLimitTotal} >= 1)`,
    ),
  ],
);

/** Restricts a coupon to zones. No rows = valid in every zone. */
export const couponZones = pgTable(
  "coupon_zones",
  {
    couponId: uuid("coupon_id")
      .notNull()
      .references(() => coupons.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.couponId, t.zoneId] })],
);

// coupon_redemptions lives in orders.ts because it references orders.
