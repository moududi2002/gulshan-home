import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { opsTransitionInput } from "@/server/modules/orders/transition.schema";
import { transitionOrder } from "@/server/modules/orders/transition.service";

/** POST { to, reason?, expectedVersion, override? }: move an order to its next status. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "ops");
  const { override, ...input } = await parseJson(req, opsTransitionInput);
  const order = await transitionOrder(db, { kind: "staff", principal, override }, id, input, meta);
  return json({ order });
});
