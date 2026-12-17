import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { storeQueueQuery } from "@/server/modules/sourcing/sourcing.schema";
import { listStoreRequests } from "@/server/modules/sourcing/sourcing.service";

/** GET: the store's pick list (its parts of confirmed orders), soonest delivery first. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "store");
  const { status } = parseQuery(req, storeQueueQuery);
  return json(await listStoreRequests(db, principal, status));
});
