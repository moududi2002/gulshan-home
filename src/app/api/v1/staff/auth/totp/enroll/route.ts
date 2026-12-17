import { totpEnrollSchema } from "@/server/auth/auth.schema";
import { beginTotpEnrollment } from "@/server/auth/staff-login.service";
import { getDb } from "@/server/db/client";
import { readSessionToken } from "@/server/http/cookies";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";

/** POST /api/v1/staff/auth/totp/enroll { surface } → { secret, otpauthUri } (shown once). */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { surface } = await parseJson(req, totpEnrollSchema);
  return json(await beginTotpEnrollment(getDb(), readSessionToken(req), surface));
});
