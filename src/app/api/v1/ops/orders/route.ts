import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { listOpsOrders } from "@/server/modules/orders/ops-orders.query";
import { opsOrderListQuery } from "@/server/modules/orders/transition.schema";

/** GET: the order board for operations, limited to the agent's zones. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "ops");
  return json(await listOpsOrders(db, principal, parseQuery(req, opsOrderListQuery)));
});
