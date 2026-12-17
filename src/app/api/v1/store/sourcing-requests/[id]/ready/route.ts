import { handleWithParams, json, parseParam, parseJson } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { readyInput } from "@/server/modules/sourcing/sourcing.schema";
import { markReady } from "@/server/modules/sourcing/sourcing.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST: mark the bags ready for the rider. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "store");
  const { bagCount } = await parseJson(req, readyInput);
  await markReady(db, actor, id, bagCount);
  return json({ ok: true });
});
