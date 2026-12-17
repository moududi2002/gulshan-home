import { and, asc, eq, gt, gte, lt, sql } from "drizzle-orm";
import type { Database, DbOrTx } from "../../db/client";
import { deliverySlots, serviceZones } from "../../db/schema";
import { AppError } from "../../http/errors";
import { getSetting } from "../settings/settings.service";
import { dhakaDayStart, isBookable, slotWindows } from "./slots";

export type PublicZone = { code: string; nameEn: string; nameBn: string; hasBoundary: boolean };

/** Active service zones in display order (for the area picker). */
export async function listZones(db: Database): Promise<PublicZone[]> {
  return db
    .select({
      code: serviceZones.code,
      nameEn: serviceZones.nameEn,
      nameBn: serviceZones.nameBn,
      hasBoundary: sql<boolean>`${serviceZones.boundary} is not null`,
    })
    .from(serviceZones)
    .where(eq(serviceZones.isActive, true))
    .orderBy(asc(serviceZones.sortOrder), asc(serviceZones.code));
}

/** The active zone whose boundary contains the point, or null (outside, or no boundaries drawn yet). */
export async function locateZone(db: Database, lat: number, lng: number): Promise<PublicZone | null> {
  const [z] = await db
    .select({ code: serviceZones.code, nameEn: serviceZones.nameEn, nameBn: serviceZones.nameBn })
    .from(serviceZones)
    .where(
      and(
        eq(serviceZones.isActive, true),
        sql`${serviceZones.boundary} is not null and ${serviceZones.boundary} @> point(${lng}, ${lat})`,
      ),
    )
    .orderBy(asc(serviceZones.sortOrder))
    .limit(1);
  return z ? { ...z, hasBoundary: true } : null;
}

export async function activeZoneByCode(db: DbOrTx, code: string) {
  const [z] = await db
    .select()
    .from(serviceZones)
    .where(and(eq(serviceZones.code, code), eq(serviceZones.isActive, true)));
  if (!z) throw new AppError("not_found", "We do not deliver to this area yet.");
  return z;
}

/**
 * Creates any missing slot rows for the booking window (today + N days, Dhaka time),
 * using the current settings. Idempotent; existing slots (and their capacity edits) are kept.
 */
export async function ensureSlots(db: DbOrTx, zoneId: string, now = new Date()) {
  const [hours, modes] = await Promise.all([
    getSetting(db, "operating_hours"),
    getSetting(db, "delivery_modes"),
  ]);
  const rows = [];
  for (let d = 0; d < modes.bookingDaysAhead; d++) {
    for (const w of slotWindows(dhakaDayStart(now, d), hours, modes.scheduledSlotMinutes)) {
      rows.push({ zoneId, ...w, capacity: modes.slotCapacityPerZone });
    }
  }
  if (rows.length) await db.insert(deliverySlots).values(rows).onConflictDoNothing();
}

export type PublicSlot = { id: string; startsAt: string; endsAt: string; available: boolean };

/** Upcoming slots for a zone with a yes/no availability (counts are not exposed). */
export async function getSlots(db: Database, zoneCode: string, now = new Date()): Promise<PublicSlot[]> {
  const zone = await activeZoneByCode(db, zoneCode);
  await ensureSlots(db, zone.id, now);
  const modes = await getSetting(db, "delivery_modes");
  const rows = await db
    .select()
    .from(deliverySlots)
    .where(
      and(
        eq(deliverySlots.zoneId, zone.id),
        eq(deliverySlots.isActive, true),
        gt(deliverySlots.startsAt, now),
        gte(deliverySlots.startsAt, dhakaDayStart(now)),
        lt(deliverySlots.startsAt, dhakaDayStart(now, modes.bookingDaysAhead)),
      ),
    )
    .orderBy(asc(deliverySlots.startsAt));
  return rows
    .filter((s) => isBookable(s.startsAt, now, modes.slotCutoffMinutes))
    .map((s) => ({
      id: s.id,
      startsAt: s.startsAt.toISOString(),
      endsAt: s.endsAt.toISOString(),
      available: s.booked < s.capacity,
    }));
}
