import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { updateVariant } from "@/server/modules/catalog/catalog.admin";
import { idParam, variantUpdateInput } from "@/server/modules/catalog/catalog.schema";

/** PATCH: edit a variant. Changing a price also needs the price permission and is audited as a price change. */
export const PATCH = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const patch = await parseJson(req, variantUpdateInput);
  return json({ variant: await updateVariant(db, actor, id, patch) });
});
