import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { scheduleRefundPolicy } from "@/server/modules/finance/config.service";
import { refundPolicyInput } from "@/server/modules/finance/finance.schema";

/** POST: schedule a new refund approval threshold (Super Admin only). */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  requirePermission(principal, "finance_config:write");
  const { effectiveFrom, reason, ...values } = await parseJson(req, refundPolicyInput);
  const row = await scheduleRefundPolicy(
    db,
    { userId: principal.userId, role: principal.roles.join(",") },
    values,
    { effectiveFrom: effectiveFrom ? new Date(effectiveFrom) : undefined, reason },
  );
  return json({ version: row }, { status: 201 });
});
