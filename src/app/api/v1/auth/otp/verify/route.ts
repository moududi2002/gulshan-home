import { otpVerifySchema } from "@/server/auth/auth.schema";
import { loginCustomerWithOtp } from "@/server/auth/customer-login.service";
import { getDb } from "@/server/db/client";
import { clearCartCookie, readCartToken, readSessionToken, sessionCookie } from "@/server/http/cookies";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { mergeGuestCart } from "@/server/modules/cart/cart.service";

/**
 * POST /api/v1/auth/otp/verify  { phone, challengeId, code } → sets the session cookie.
 * A guest cart from before sign-in is merged into the customer's cart.
 */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const input = await parseJson(req, otpVerifySchema);
  const db = getDb();
  const result = await loginCustomerWithOtp(db, { ...input, previousToken: readSessionToken(req) }, meta);
  const headers = new Headers({ "set-cookie": sessionCookie(result.token, result.expiresAt) });
  const guestToken = readCartToken(req);
  if (guestToken) {
    // Best effort: a failed merge must not undo a successful sign-in.
    try {
      await mergeGuestCart(db, result.userId, guestToken);
      headers.append("set-cookie", clearCartCookie());
    } catch (err) {
      console.error(`[${meta.requestId}] guest cart merge failed`, err);
    }
  }
  return json({ user: { id: result.userId }, isNewAccount: result.isNewAccount }, { status: 200, headers });
});
