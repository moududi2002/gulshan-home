import { otpVerifySchema } from "@/server/auth/auth.schema";
import { loginCustomerWithOtp } from "@/server/auth/customer-login.service";
import { getDb } from "@/server/db/client";
import { readSessionToken, sessionCookie } from "@/server/http/cookies";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";

/** POST /api/v1/auth/otp/verify  { phone, challengeId, code } → sets the session cookie. */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const input = await parseJson(req, otpVerifySchema);
  const result = await loginCustomerWithOtp(
    getDb(),
    { ...input, previousToken: readSessionToken(req) },
    meta,
  );
  return json(
    { user: { id: result.userId }, isNewAccount: result.isNewAccount },
    { status: 200, headers: { "set-cookie": sessionCookie(result.token, result.expiresAt) } },
  );
});
