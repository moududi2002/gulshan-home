import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { ridersQuery } from "@/server/modules/delivery/delivery.schema";
import { listZoneRiders } from "@/server/modules/delivery/delivery.service";

/** GET ?zoneId=: riders of a zone, with their status and current load. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "ops");
  const { zoneId } = parseQuery(req, ridersQuery);
  return json(await listZoneRiders(db, principal, zoneId));
});
