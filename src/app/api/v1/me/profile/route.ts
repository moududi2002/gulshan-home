import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { profileInput, updateName } from "@/server/modules/profile/profile.service";

/** PATCH { name }: change the signed-in customer's name (null clears it). */
export const PATCH = handle(async (req) => {
  assertSameOrigin(req);
  const db = getDb();
  const principal = await requirePrincipal(db, req, "shop");
  requirePermission(principal, "profile:write");
  const { name } = await parseJson(req, profileInput);
  return json({ profile: await updateName(db, principal.userId, name) });
});
