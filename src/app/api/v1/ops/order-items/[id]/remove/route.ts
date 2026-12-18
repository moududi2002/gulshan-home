import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { removeLineInput } from "@/server/modules/sourcing/sourcing.schema";
import { removeLine } from "@/server/modules/sourcing/sourcing.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { reason }: ops drop a line (e.g. not found and no acceptable substitute). */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const { reason } = await parseJson(req, removeLineInput);
  await removeLine(db, actor, id, reason);
  return json({ ok: true });
});
