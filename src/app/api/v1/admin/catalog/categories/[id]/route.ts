import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { updateCategory } from "@/server/modules/catalog/catalog.admin";
import { categoryUpdateInput, idParam } from "@/server/modules/catalog/catalog.schema";

/** PATCH: edit a category (name, parent, order, active flag). */
export const PATCH = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const patch = await parseJson(req, categoryUpdateInput);
  return json({ category: await updateCategory(db, actor, id, patch) });
});
