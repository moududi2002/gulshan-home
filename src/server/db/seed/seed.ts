import type { Database } from "../client";
import { eq, isNull } from "drizzle-orm";
import {
  categories,
  refundPolicies,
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
