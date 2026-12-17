import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { scheduleRiderPayRule } from "@/server/modules/finance/config.service";
import { riderPayInput } from "@/server/modules/finance/finance.schema";

/** POST: schedule a new rider pay version (Super Admin only). zoneId null = all zones. */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  requirePermission(principal, "finance_config:write");
  const { zoneId, effectiveFrom, reason, ...values } = await parseJson(req, riderPayInput);
  const row = await scheduleRiderPayRule(
    db,
    { userId: principal.userId, role: principal.roles.join(",") },
    zoneId,
    values,
    { effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : undefined, reason },
  );
  return json({ version: row }, { status: 201 });
});
