import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { addVariant } from "@/server/modules/catalog/catalog.admin";
import { idParam, variantCreateInput } from "@/server/modules/catalog/catalog.schema";

/** POST: add a sellable variant (size/pack) to a product. Needs price permission. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const input = await parseJson(req, variantCreateInput);
  return json({ variant: await addVariant(db, actor, id, input) }, { status: 201 });
});
