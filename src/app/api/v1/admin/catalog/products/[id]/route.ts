import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { updateProduct } from "@/server/modules/catalog/catalog.admin";
import { idParam, productUpdateInput } from "@/server/modules/catalog/catalog.schema";

/** PATCH: edit product details or hide it (`isActive: false`). */
export const PATCH = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const patch = await parseJson(req, productUpdateInput);
  return json({ product: await updateProduct(db, actor, id, patch) });
});
