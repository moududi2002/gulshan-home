import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { staffDecisionInput } from "@/server/modules/sourcing/sourcing.schema";
import { staffWrite } from "@/server/modules/sourcing/staff-route";
import { decideSubstitution } from "@/server/modules/sourcing/substitution.service";

/** POST { accept, note }: ops record the customer's answer given on the phone. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "ops");
  const { accept, note } = await parseJson(req, staffDecisionInput);
  await decideSubstitution(db, { kind: "staff", principal: actor.principal, meta, note }, id, accept);
  return json({ ok: true });
});
