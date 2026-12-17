import { type Principal, requirePermission, requirePrincipal } from "../../auth/authorize";
import type { Permission } from "../../auth/permissions";
import { type Database, getDb } from "../../db/client";

/** Signed-in customer holding `permission` (own scope). */
export async function customerWith(
  req: Request,
  permission: Permission,
): Promise<{ db: Database; principal: Principal }> {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "shop");
  requirePermission(principal, permission);
  return { db, principal };
}
