import type { Database } from "../client";
import { eq, isNull, notInArray, sql } from "drizzle-orm";
import { PERMISSIONS, type RoleKey } from "../../auth/permissions";
import {
  categories,
  permissions,
  refundPolicies,
  rolePermissions,
  riderPayRules,
  roles,
  serviceZones,
  systemSettings,
  zonePricingRules,
} from "../schema";
import { CATEGORY_SEED, FINANCE_SEED, ROLE_SEED, SETTING_SEED, ZONE_SEED } from "./reference-data";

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
    // Settings added to an existing key later (e.g. delivery_modes.slotCapacityPerZone) are
    // filled in without touching values an admin already changed: existing keys win.
    for (const setting of SETTING_SEED) {
      if (!setting.value || typeof setting.value !== "object" || Array.isArray(setting.value)) continue;
      await tx.execute(sql`
        update system_settings
        set value = ${JSON.stringify(setting.value)}::jsonb || value
        where key = ${setting.key} and jsonb_typeof(value) = 'object'
          and not (value ?& array[${sql.join(
            Object.keys(setting.value).map((k) => sql`${k}`),
            sql`, `,
          )}]::text[])
      `);
    }

    // Financial configuration: first version per scope, only if none exists.
    const now = new Date();
    const base = { effectiveFrom: now, reason: FINANCE_SEED.reason };
    let pricing = 0;
    for (const zone of await tx.select({ id: serviceZones.id }).from(serviceZones)) {
      const has = await tx.$count(zonePricingRules, eq(zonePricingRules.zoneId, zone.id));
      if (has === 0) {
        await tx.insert(zonePricingRules).values({ ...FINANCE_SEED.zonePricing, zoneId: zone.id, ...base });
        pricing += 1;
      }
    }
    let rider = 0;
    if ((await tx.$count(riderPayRules, isNull(riderPayRules.zoneId))) === 0) {
      await tx.insert(riderPayRules).values({ ...FINANCE_SEED.riderPay, peakWindows: [], ...base });
      rider = 1;
    }
    let refund = 0;
    if ((await tx.$count(refundPolicies)) === 0) {
      await tx.insert(refundPolicies).values({ ...FINANCE_SEED.refundPolicy, ...base });
      refund = 1;
    }

    // Permission matrix: code is the source of truth, the tables mirror it exactly.
    const permRows = Object.entries(PERMISSIONS).map(([key, p]) => ({ key, description: p.description }));
    await tx
      .insert(permissions)
      .values(permRows)
      .onConflictDoUpdate({ target: permissions.key, set: { description: sql`excluded.description` } });
    const allPerms = await tx.select().from(permissions);
    const allRoles = await tx.select().from(roles);
    const roleId = new Map(allRoles.map((x) => [x.key, x.id]));
    const mapping = allPerms.flatMap((perm) => {
      const def = PERMISSIONS[perm.key as keyof typeof PERMISSIONS];
      if (!def) return [];
      return Object.entries(def.grants).map(([role, scope]) => ({
        roleId: roleId.get(role as RoleKey)!,
        permissionId: perm.id,
        scope,
      }));
    });
    await tx.delete(rolePermissions);
    await tx.insert(rolePermissions).values(mapping);
    // Permissions removed from the code are removed from the table too.
    await tx.delete(permissions).where(notInArray(permissions.key, Object.keys(PERMISSIONS)));

    return {
      roles: r.length,
      zones: z.length,
      categories: c.length,
      settings: s.length,
      zonePricing: pricing,
      riderPay: rider,
      refundPolicy: refund,
    };
  });
}
