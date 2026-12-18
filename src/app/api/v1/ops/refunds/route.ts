import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { refundListQuery } from "@/server/modules/refunds/refunds.schema";
import { listRefunds } from "@/server/modules/refunds/refunds.service";

/** GET ?status=&orderId=: refunds in the staff member's zones (all zones for managers). */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "ops");
  return json(await listRefunds(db, principal, parseQuery(req, refundListQuery)));
});
