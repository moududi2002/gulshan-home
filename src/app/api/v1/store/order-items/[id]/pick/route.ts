import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { pickInput } from "@/server/modules/sourcing/sourcing.schema";
import { pickLine } from "@/server/modules/sourcing/sourcing.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { result: "picked", finalWeightG? } | { result: "not_found" }: mark one line. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "store");
  await pickLine(db, actor, id, await parseJson(req, pickInput));
  return json({ ok: true });
});
