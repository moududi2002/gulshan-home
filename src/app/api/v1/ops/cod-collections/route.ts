import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { codListQuery } from "@/server/modules/delivery/delivery.schema";
import { listCodCollections } from "@/server/modules/delivery/delivery.service";

/** GET ?status=: cash collected by riders, for shift-end reconciliation. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "ops");
  return json(await listCodCollections(db, principal, parseQuery(req, codListQuery).status));
});
