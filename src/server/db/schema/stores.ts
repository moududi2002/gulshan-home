import { sql } from "drizzle-orm";
import {
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, timestamps } from "./_shared";
import { storeStaffRole, storeStatus, storeType } from "./enums";
import { users } from "./identity";
import { serviceZones } from "./zones";

/** Weekly opening hours in Asia/Dhaka local time, e.g. `{ "mon": [["08:00","22:00"]], ... }`. */
export type OpeningHours = Partial<
  Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", [string, string][]>
>;

/** Partner shops we source from. `hub` is reserved for a future dark store. */
export const stores = pgTable(
  "stores",
  {
    id: id(),
    zoneId: uuid("zone_id")
      .notNull()
      .references(() => serviceZones.id, { onDelete: "restrict" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    type: storeType("type").notNull().default("partner"),
    status: storeStatus("status").notNull().default("pending"),
    phone: text("phone"),
    addressText: text("address_text").notNull(),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    openingHours: jsonb("opening_hours").$type<OpeningHours>().notNull().default({}),
    prepTimeMin: integer("prep_time_min").notNull().default(15),
    /** Marketplace commission in basis points (later). Null while we buy at cost. */
    commissionBps: integer("commission_bps"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("stores_slug_uq").on(t.slug),
    index("stores_zone_status_idx").on(t.zoneId, t.status),
    check("stores_prep_time", sql`${t.prepTimeMin} between 0 and 240`),
    check("stores_commission_bps", sql`${t.commissionBps} is null or ${t.commissionBps} between 0 and 10000`),
  ],
);

/** Links store-portal users to their store (enforces the `:store` permission scope). */
export const storeStaff = pgTable(
  "store_staff",
  {
    storeId: uuid("store_id")
      .notNull()
      .references(() => stores.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: storeStaffRole("role").notNull().default("staff"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.storeId, t.userId] }), index("store_staff_user_idx").on(t.userId)],
);
