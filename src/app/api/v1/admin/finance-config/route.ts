import { asc } from "drizzle-orm";
import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { refundPolicies, riderPayRules, serviceZones, zonePricingRules } from "@/server/db/schema";
import { handle, json } from "@/server/http/handler";

/** GET /api/v1/admin/finance-config → every version (current, scheduled, past) with history links. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  requirePermission(principal, "finance_config:read");
  const [zones, zonePricing, riderPay, refund] = await Promise.all([
    db
      .select({ id: serviceZones.id, code: serviceZones.code, nameEn: serviceZones.nameEn })
      .from(serviceZones)
      .orderBy(asc(serviceZones.sortOrder)),
    db.select().from(zonePricingRules).orderBy(asc(zonePricingRules.effectiveFrom)),
    db.select().from(riderPayRules).orderBy(asc(riderPayRules.effectiveFrom)),
    db.select().from(refundPolicies).orderBy(asc(refundPolicies.effectiveFrom)),
  ]);
  return json({ serverTime: new Date().toISOString(), zones, zonePricing, riderPay, refundPolicies: refund });
});
