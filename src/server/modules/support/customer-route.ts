import { type Principal, requirePermission, requirePrincipal } from "../../auth/authorize";
import { type Database, getDb } from "../../db/client";

/** Signed-in customer who may open and answer their own support requests. */
export async function ticketOwner(req: Request): Promise<{ db: Database; principal: Principal }> {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "shop");
  requirePermission(principal, "support:request");
  return { db, principal };
}
