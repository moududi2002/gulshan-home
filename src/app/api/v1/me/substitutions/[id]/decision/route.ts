import { assertSameOrigin, handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { customerWith } from "@/server/modules/orders/customer-route";
import { customerDecisionInput } from "@/server/modules/sourcing/sourcing.schema";
import { decideSubstitution } from "@/server/modules/sourcing/substitution.service";

/** POST { accept }: the customer accepts or declines a substitute or a higher price. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const { db, principal } = await customerWith(req, "substitution:decide");
  const { accept } = await parseJson(req, customerDecisionInput);
  await decideSubstitution(db, { kind: "customer", principal, meta }, id, accept);
  return json({ ok: true });
});
