import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { pickUpAssignment } from "@/server/modules/delivery/delivery.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: bags collected from every store. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "rider");
  await pickUpAssignment(db, actor, id);
  return json({ ok: true });
});
