import type { Database } from "../client";
import { categories, roles, serviceZones, systemSettings } from "../schema";
import { CATEGORY_SEED, ROLE_SEED, SETTING_SEED, ZONE_SEED } from "./reference-data";

/**
 * Inserts reference data. Safe to run many times: existing rows are kept as they are,
 * so values changed later in the admin panel are never overwritten.
 */
export async function seedReferenceData(db: Database) {
  return db.transaction(async (tx) => {
    const r = await tx
      .insert(roles)
      .values([...ROLE_SEED])
      .onConflictDoNothing()
      .returning({ id: roles.id });
    const z = await tx
      .insert(serviceZones)
      .values([...ZONE_SEED])
      .onConflictDoNothing()
      .returning({ id: serviceZones.id });
    const c = await tx
      .insert(categories)
      .values(CATEGORY_SEED.map((cat, i) => ({ ...cat, sortOrder: i + 1 })))
      .onConflictDoNothing()
      .returning({ id: categories.id });
    const s = await tx
      .insert(systemSettings)
      .values(SETTING_SEED)
      .onConflictDoNothing()
      .returning({ key: systemSettings.key });
    return { roles: r.length, zones: z.length, categories: c.length, settings: s.length };
  });
}
