import { type Principal, requirePrincipal } from "../../auth/authorize";
import type { Surface } from "../../auth/policy";
import { type Database, getDb } from "../../db/client";
import type { RequestMeta } from "../../http/context";
import { assertSameOrigin } from "../../http/handler";

/** Same-origin staff write on a surface: returns the db and an actor for services. */
export async function staffWrite(
  req: Request,
  meta: RequestMeta,
  surface: Surface,
): Promise<{ db: Database; actor: { principal: Principal; meta: RequestMeta } }> {
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, surface);
  return { db, actor: { principal, meta } };
}
