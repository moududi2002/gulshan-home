import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseJson } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { adminListCategories, createCategory } from "@/server/modules/catalog/catalog.admin";
import { categoryCreateInput } from "@/server/modules/catalog/catalog.schema";

/** GET: every category, including inactive ones (admin). */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  requirePermission(principal, "catalog:read");
  return json({ categories: await adminListCategories(db) });
});

/** POST: create a category. */
export const POST = handle(async (req, meta) => {
  const { db, actor } = await adminWriteActor(req, meta);
  const input = await parseJson(req, categoryCreateInput);
  return json({ category: await createCategory(db, actor, input) }, { status: 201 });
});
