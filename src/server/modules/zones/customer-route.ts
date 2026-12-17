import { type Principal, requirePermission, requirePrincipal } from "../../auth/authorize";
import { getDb, type Database } from "../../db/client";

/** Signed-in customer with permission to manage their own addresses. */
export async function addressOwner(req: Request): Promise<{ db: Database; principal: Principal }> {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "shop");
  requirePermission(principal, "address:write");
  return { db, principal };
}
