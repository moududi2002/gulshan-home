import { requirePermission } from "../../auth/authorize";
import type { Database } from "../../db/client";
import { type Actor, audit } from "../sourcing/sourcing.service";
import { type BusinessProfile, getBusinessProfile, putSetting } from "./settings.service";

/** Saves the business details shown on Contact, About, Privacy and Terms. Audited with before/after. */
export async function updateBusinessProfile(db: Database, actor: Actor, input: BusinessProfile) {
  requirePermission(actor.principal, "settings:write");
  return db.transaction(async (tx) => {
    const before = await getBusinessProfile(tx);
    const after = await putSetting(tx, "business_profile", input, actor.principal.userId);
    await audit(tx, actor, "settings.business_profile", "system_setting", "business_profile", {
      before,
      after,
    });
    return after;
  });
}
