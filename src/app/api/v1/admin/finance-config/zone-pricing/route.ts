import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { scheduleZonePricing } from "@/server/modules/finance/config.service";
import { zonePricingInput } from "@/server/modules/finance/finance.schema";

/** POST: schedule a new zone pricing version (Super Admin only). */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  requirePermission(principal, "finance_config:write");
  const { zoneId, effectiveFrom, reason, ...values } = await parseJson(req, zonePricingInput);
  const row = await scheduleZonePricing(
    db,
    { userId: principal.userId, role: principal.roles.join(",") },
    zoneId,
    values,
    { effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : undefined, reason },
  );
  return json({ version: row }, { status: 201 });
});
