import { requirePrincipal } from "../../auth/authorize";
import { getDb } from "../../db/client";
import type { RequestMeta } from "../../http/context";
import { assertSameOrigin } from "../../http/handler";
import type { Actor } from "./catalog.admin";

/** Common start of an admin catalog write: CSRF check, admin session (with 2FA), actor. */
export async function adminWriteActor(
  req: Request,
  meta: RequestMeta,
): Promise<{ db: ReturnType<typeof getDb>; actor: Actor }> {
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  return { db, actor: { principal, meta } };
}
