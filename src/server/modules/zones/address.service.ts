import { and, asc, desc, eq, isNull, ne, sql } from "drizzle-orm";
import { normalizeBdPhone } from "../../auth/phone";
import type { Database, DbOrTx } from "../../db/client";
import { addresses, serviceZones } from "../../db/schema";
import { AppError } from "../../http/errors";
import type { AddressCreateInput, AddressUpdateInput } from "./address.schema";
import { activeZoneByCode } from "./zones.service";

/** Customer address book. Every function is scoped to the signed-in customer's own rows. */

const MAX_ADDRESSES_PER_USER = 20;

const publicColumns = {
  id: addresses.id,
  label: addresses.label,
  zoneCode: serviceZones.code,
  zoneNameEn: serviceZones.nameEn,
  zoneNameBn: serviceZones.nameBn,
  recipientName: addresses.recipientName,
  recipientPhone: addresses.recipientPhone,
  road: addresses.road,
  house: addresses.house,
  flat: addresses.flat,
  floor: addresses.floor,
  landmark: addresses.landmark,
  deliveryNote: addresses.deliveryNote,
  lat: addresses.lat,
  lng: addresses.lng,
  isDefault: addresses.isDefault,
};

export async function listAddresses(db: Database, userId: string) {
  return db
    .select(publicColumns)
    .from(addresses)
    .innerJoin(serviceZones, eq(serviceZones.id, addresses.zoneId))
    .where(and(eq(addresses.userId, userId), isNull(addresses.deletedAt)))
    .orderBy(desc(addresses.isDefault), asc(addresses.createdAt));
}

async function getOwnAddress(db: DbOrTx, userId: string, id: string) {
  const [row] = await db
    .select(publicColumns)
    .from(addresses)
    .innerJoin(serviceZones, eq(serviceZones.id, addresses.zoneId))
    .where(and(eq(addresses.id, id), eq(addresses.userId, userId), isNull(addresses.deletedAt)));
  if (!row) throw new AppError("not_found", "Address not found.");
  return row;
}

function phoneOrThrow(input: string): string {
  const phone = normalizeBdPhone(input);
  if (!phone) throw new AppError("bad_request", "Enter a valid Bangladeshi mobile number.");
  return phone;
}

/** A map pin must fall inside the chosen zone when that zone has a drawn boundary. */
async function assertPinInZone(
  db: DbOrTx,
  zoneId: string,
  lat: number | null | undefined,
  lng: number | null | undefined,
) {
  if (lat == null || lng == null) return;
  const [z] = await db
    .select({
      hasBoundary: sql<boolean>`${serviceZones.boundary} is not null`,
      inside: sql<boolean>`coalesce(${serviceZones.boundary} @> point(${lng}, ${lat}), false)`,
      nameEn: serviceZones.nameEn,
    })
    .from(serviceZones)
    .where(eq(serviceZones.id, zoneId));
  if (z?.hasBoundary && !z.inside) {
    throw new AppError(
      "bad_request",
      `This map pin is outside ${z.nameEn}. Choose the right area or move the pin.`,
    );
  }
}

async function clearOtherDefaults(tx: DbOrTx, userId: string, keepId: string) {
  await tx
    .update(addresses)
    .set({ isDefault: false })
    .where(and(eq(addresses.userId, userId), ne(addresses.id, keepId), eq(addresses.isDefault, true)));
}

export async function createAddress(db: Database, userId: string, input: AddressCreateInput) {
  const { zone: zoneCode, isDefault, ...rest } = input;
  const recipientPhone = phoneOrThrow(input.recipientPhone);
  return db.transaction(async (tx) => {
    const zone = await activeZoneByCode(tx, zoneCode);
    await assertPinInZone(tx, zone.id, input.lat, input.lng);
    // Serialise address writes per user so the count and default rules hold under races.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`addresses:${userId}`}))`);
    const count = await tx.$count(addresses, and(eq(addresses.userId, userId), isNull(addresses.deletedAt)));
    if (count >= MAX_ADDRESSES_PER_USER) {
      throw new AppError("bad_request", `You can save up to ${MAX_ADDRESSES_PER_USER} addresses.`);
    }
    const makeDefault = isDefault === true || count === 0;
    const [row] = await tx
      .insert(addresses)
      .values({ ...rest, recipientPhone, userId, zoneId: zone.id, isDefault: false })
      .returning({ id: addresses.id });
    if (makeDefault) {
      await clearOtherDefaults(tx, userId, row.id);
      await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, row.id));
    }
    return getOwnAddress(tx, userId, row.id);
  });
}

export async function updateAddress(db: Database, userId: string, id: string, patch: AddressUpdateInput) {
  const { zone: zoneCode, isDefault, recipientPhone, ...rest } = patch;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`addresses:${userId}`}))`);
    const [current] = await tx
      .select()
      .from(addresses)
      .where(and(eq(addresses.id, id), eq(addresses.userId, userId), isNull(addresses.deletedAt)));
    if (!current) throw new AppError("not_found", "Address not found.");

    const zoneId = zoneCode ? (await activeZoneByCode(tx, zoneCode)).id : current.zoneId;
    const lat = patch.lat !== undefined ? patch.lat : current.lat;
    const lng = patch.lng !== undefined ? patch.lng : current.lng;
    await assertPinInZone(tx, zoneId, lat, lng);

    await tx
      .update(addresses)
      .set({
        ...rest,
        zoneId,
        ...(recipientPhone !== undefined ? { recipientPhone: phoneOrThrow(recipientPhone) } : {}),
      })
      .where(eq(addresses.id, id));
    if (isDefault === true) {
      await clearOtherDefaults(tx, userId, id);
      await tx.update(addresses).set({ isDefault: true }).where(eq(addresses.id, id));
    } else if (isDefault === false) {
      await tx.update(addresses).set({ isDefault: false }).where(eq(addresses.id, id));
    }
    return getOwnAddress(tx, userId, id);
  });
}

/** Soft delete: past orders keep their own address snapshot. */
export async function deleteAddress(db: Database, userId: string, id: string) {
  const res = await db
    .update(addresses)
    .set({ deletedAt: new Date(), isDefault: false })
    .where(and(eq(addresses.id, id), eq(addresses.userId, userId), isNull(addresses.deletedAt)))
    .returning({ id: addresses.id });
  if (res.length === 0) throw new AppError("not_found", "Address not found.");
}
