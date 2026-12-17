import { bigint, customType, timestamp, uuid } from "drizzle-orm/pg-core";
import { uuidv7 } from "../../lib/uuid";

/** Primary key: UUID v7 generated in the app (time-ordered, non-guessable enough for URLs). */
export const id = () =>
  uuid("id")
    .primaryKey()
    .$defaultFn(() => uuidv7());

/** All timestamps are stored in UTC (`timestamptz`). Display in Asia/Dhaka only at the edge. */
export const tz = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });

export const createdAt = () => tz("created_at").notNull().defaultNow();
export const updatedAt = () =>
  tz("updated_at")
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

export const timestamps = () => ({ createdAt: createdAt(), updatedAt: updatedAt() });

/**
 * Money column: integer paisa (1 BDT = 100 paisa) as BIGINT.
 * Read as a JS number; amounts stay far below Number.MAX_SAFE_INTEGER.
 */
export const paisa = (name: string) => bigint(name, { mode: "number" });

/**
 * Native PostgreSQL `polygon`, used for service-zone boundaries.
 * Stored as text like `((lng1,lat1),(lng2,lat2),...)`; containment is checked in SQL
 * with `polygon @> point(lng, lat)`. No PostGIS needed at this scale.
 */
export const polygon = customType<{ data: string; driverData: string }>({
  dataType() {
    return "polygon";
  },
});

/** Client IP address (`inet`). */
export const inet = customType<{ data: string; driverData: string }>({
  dataType() {
    return "inet";
  },
});
