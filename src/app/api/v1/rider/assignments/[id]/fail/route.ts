import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { failInput } from "@/server/modules/delivery/delivery.schema";
import { failAssignment } from "@/server/modules/delivery/delivery.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { reason, note? }: the delivery could not be completed. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "rider");
  await failAssignment(db, actor, id, await parseJson(req, failInput));
  return json({ ok: true });
});
