import { otpRequestSchema } from "@/server/auth/auth.schema";
import { requestOtp } from "@/server/auth/otp.service";
import { getSmsSender } from "@/server/auth/sms";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";

/** POST /api/v1/staff/auth/otp/request { phone }. Same answer for staff and non-staff numbers. */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const { phone } = await parseJson(req, otpRequestSchema);
  const result = await requestOtp(getDb(), getSmsSender(), { phone, purpose: "staff_login" }, meta);
  return json(result, { status: 201 });
});
