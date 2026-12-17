import { staffOtpVerifySchema } from "@/server/auth/auth.schema";
import { staffLoginWithOtp } from "@/server/auth/staff-login.service";
import { getDb } from "@/server/db/client";
import { readSessionToken, sessionCookie } from "@/server/http/cookies";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";

/** POST /api/v1/staff/auth/otp/verify { phone, challengeId, code, surface } → { mfa } + cookie. */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const input = await parseJson(req, staffOtpVerifySchema);
  const r = await staffLoginWithOtp(getDb(), { ...input, previousToken: readSessionToken(req) }, meta);
  return json({ mfa: r.mfa }, { headers: { "set-cookie": sessionCookie(r.token, r.expiresAt) } });
});
