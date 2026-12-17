import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json } from "@/server/http/handler";
import { listOwnEarnings } from "@/server/modules/delivery/delivery.service";

/** GET: the signed-in rider's pay per delivery, with paid and unpaid totals. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "rider");
  return json(await listOwnEarnings(db, principal));
});
