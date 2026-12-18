import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { assignRiderInput } from "@/server/modules/delivery/delivery.schema";
import { assignRider } from "@/server/modules/delivery/delivery.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { riderId }: give a packed order (or a failed delivery) to a rider of its area. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const { riderId } = await parseJson(req, assignRiderInput);
  return json({ assignment: await assignRider(db, actor, id, riderId) }, { status: 201 });
});
