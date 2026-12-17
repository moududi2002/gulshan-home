import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { removeImage } from "@/server/modules/catalog/catalog.admin";
import { idParam } from "@/server/modules/catalog/catalog.schema";

/** DELETE: remove a product image. */
export const DELETE = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  await removeImage(db, actor, id);
  return json({ ok: true });
});
