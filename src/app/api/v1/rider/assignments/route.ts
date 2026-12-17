import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { riderListQuery } from "@/server/modules/delivery/delivery.schema";
import { listRiderAssignments } from "@/server/modules/delivery/delivery.service";

/** GET ?scope=active|history: the signed-in rider's deliveries. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "rider");
  return json(await listRiderAssignments(db, principal, parseQuery(req, riderListQuery).scope ?? "active"));
});
