import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseJson } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { updateBusinessProfile } from "@/server/modules/settings/business.service";
import { businessProfileSchema, getBusinessProfile } from "@/server/modules/settings/settings.service";

/** GET: the business details shown on the public pages. */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  requirePermission(principal, "settings:write");
  return json({ profile: await getBusinessProfile(db) });
});

/** PUT: replace them (every field; empty ones as null). Audited. */
export const PUT = handle(async (req, meta) => {
  const { db, actor } = await adminWriteActor(req, meta);
  const input = await parseJson(req, businessProfileSchema.strict());
  return json({ profile: await updateBusinessProfile(db, actor, input) });
});
