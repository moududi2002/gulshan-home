import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { deliverInput } from "@/server/modules/delivery/delivery.schema";
import { deliverAssignment } from "@/server/modules/delivery/delivery.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { code, collectedPaisa?, distanceM? }: hand over with the customer's code. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "rider");
  const earning = await deliverAssignment(db, actor, id, await parseJson(req, deliverInput));
  return json({ ok: true, earningPaisa: earning.totalPaisa });
});
