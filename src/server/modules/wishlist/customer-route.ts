import { type Principal, requirePermission, requirePrincipal } from "../../auth/authorize";
import { type Database, getDb } from "../../db/client";

/** Signed-in customer who may manage their own wishlist. */
export async function wishlistOwner(req: Request): Promise<{ db: Database; principal: Principal }> {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "shop");
  requirePermission(principal, "wishlist:write");
  return { db, principal };
}
