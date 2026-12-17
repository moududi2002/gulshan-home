import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { addImage } from "@/server/modules/catalog/catalog.admin";
import { idParam, imageCreateInput } from "@/server/modules/catalog/catalog.schema";

/** POST: attach an HTTPS image URL (with photo credit) to a product. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const input = await parseJson(req, imageCreateInput);
  return json({ image: await addImage(db, actor, id, input) }, { status: 201 });
});
