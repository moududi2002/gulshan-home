import { totpVerifySchema } from "@/server/auth/auth.schema";
import { verifyStaffTotp } from "@/server/auth/staff-login.service";
import { getDb } from "@/server/db/client";
import { readSessionToken, sessionCookie } from "@/server/http/cookies";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";

/** POST /api/v1/staff/auth/totp/verify { surface, code } → verified session cookie. */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const { surface, code } = await parseJson(req, totpVerifySchema);
  const s = await verifyStaffTotp(getDb(), readSessionToken(req), surface, code, meta);
  return json({ ok: true }, { headers: { "set-cookie": sessionCookie(s.token, s.expiresAt) } });
});
