import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, paisa, polygon, timestamps, tz } from "./_shared";
import { users } from "./identity";

/**
 * Configurable delivery areas (Gulshan 1, Gulshan 2, Banani at launch).
 * Never hard-code zones in app code; read them from this table.
 */
export const serviceZones = pgTable(
  "service_zones",
  {
    id: id(),
    code: text("code").notNull(),
    nameEn: text("name_en").notNull(),
    nameBn: text("name_bn").notNull(),
    /** Optional boundary; when null, the zone is matched by the area the customer picks. */
    boundary: polygon("boundary"),
    baseDeliveryFeePaisa: paisa("base_delivery_fee_paisa").notNull().default(0),
    /** Subtotal at or above which delivery is free. Null = never free. */
    freeDeliveryThresholdPaisa: paisa("free_delivery_threshold_paisa"),
    /** Subtotal below which the small-order fee applies. Null = no small-order fee. */
    smallOrderThresholdPaisa: paisa("small_order_threshold_paisa"),
    smallOrderFeePaisa: paisa("small_order_fee_paisa").notNull().default(0),
    minOrderPaisa: paisa("min_order_paisa").notNull().default(0),
    /** Max COD order value; null = no limit. */
    codLimitPaisa: paisa("cod_limit_paisa"),
    isActive: boolean("is_active").notNull().default(true),
    sortOrder: integer("sort_order").notNull().default(0),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("service_zones_code_uq").on(t.code),
    check("service_zones_code_format", sql`${t.code} ~ '^[A-Z0-9_]{2,40}$'`),
    check(
      "service_zones_fees_nonneg",
      sql`${t.baseDeliveryFeePaisa} >= 0 and ${t.smallOrderFeePaisa} >= 0 and ${t.minOrderPaisa} >= 0`,
    ),
  ],
);

/** Which zones an ops agent or rider works in (enforces `:zone` permission scope). */
export const staffZones = pgTable(
  "staff_zones",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "cascade" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.zoneId] }), index("staff_zones_zone_idx").on(t.zoneId)],
);

export const addresses = pgTable(
  "addresses",
  {
    id: id(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "restrict" }),
    label: text("label"),
    recipientName: text("recipient_name").notNull(),
    recipientPhone: text("recipient_phone").notNull(),
    road: text("road").notNull(),
    house: text("house").notNull(),
    flat: text("flat"),
    floor: text("floor"),
    landmark: text("landmark"),
    deliveryNote: text("delivery_note"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    isDefault: boolean("is_default").notNull().default(false),
    deletedAt: tz("deleted_at"),
    ...timestamps(),
  },
  (t) => [
    index("addresses_user_idx").on(t.userId),
    uniqueIndex("addresses_one_default_per_user_uq")
      .on(t.userId)
      .where(sql`${t.isDefault} and ${t.deletedAt} is null`),
    check(
      "addresses_lat_lng_valid",
      sql`(${t.lat} is null and ${t.lng} is null) or (${t.lat} between -90 and 90 and ${t.lng} between -180 and 180)`,
    ),
  ],
);

/** Scheduled 1-hour delivery slots per zone. Capacity is decremented inside the checkout transaction. */
export const deliverySlots = pgTable(
  "delivery_slots",
  {
    id: id(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "cascade" }),
    startsAt: tz("starts_at").notNull(),
    endsAt: tz("ends_at").notNull(),
    capacity: integer("capacity").notNull(),
    booked: integer("booked").notNull().default(0),
    isActive: boolean("is_active").notNull().default(true),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("delivery_slots_zone_start_uq").on(t.zoneId, t.startsAt),
    check("delivery_slots_capacity", sql`${t.booked} >= 0 and ${t.booked} <= ${t.capacity}`),
    check("delivery_slots_window", sql`${t.endsAt} > ${t.startsAt}`),
  ],
);

/** "Tell me when you deliver to my area" sign-ups from outside the service zones. */
export const serviceAreaWaitlist = pgTable("service_area_waitlist", {
  id: id(),
  phone: text("phone"),
  email: text("email"),
  areaText: text("area_text").notNull(),
  lat: doublePrecision("lat"),
  lng: doublePrecision("lng"),
  notifiedAt: tz("notified_at"),
  createdAt: createdAt(),
});
