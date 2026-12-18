import { handleWithParams, json, parseParam, parseJson } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { rejectInput } from "@/server/modules/sourcing/sourcing.schema";
import { rejectRequest } from "@/server/modules/sourcing/sourcing.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: reject it (items go back to ops for another store). */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "store");
  const { reason } = await parseJson(req, rejectInput);
  await rejectRequest(db, actor, id, reason);
  return json({ ok: true });
});
