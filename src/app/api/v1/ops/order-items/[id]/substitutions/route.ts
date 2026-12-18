import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { proposeInput } from "@/server/modules/sourcing/sourcing.schema";
import { staffWrite } from "@/server/modules/sourcing/staff-route";
import { proposeSubstitution } from "@/server/modules/sourcing/substitution.service";

/** POST: ops offer a replacement for a missing item, or a new price for the same item. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const substitution = await proposeSubstitution(db, actor, id, await parseJson(req, proposeInput));
  return json({ substitution }, { status: 201 });
});
