import { z } from "zod";
import { normalizeBdPhone } from "./phone";

/** Accepts local formats and returns E.164; rejects anything that is not a BD mobile number. */
export const bdPhone = z
  .string()
  .max(24)
  .transform((v, ctx) => {
    const e164 = normalizeBdPhone(v);
    if (!e164) {
      ctx.addIssue({ code: "custom", message: "Enter a valid Bangladeshi mobile number" });
      return z.NEVER;
    }
    return e164;
  });

export const otpRequestSchema = z.strictObject({ phone: bdPhone });

export const otpVerifySchema = z.strictObject({
  phone: bdPhone,
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
});

export const staffSurface = z.enum(["admin", "ops", "store", "rider", "support"]);

export const staffOtpVerifySchema = otpVerifySchema.extend({ surface: staffSurface });

export const totpEnrollSchema = z.strictObject({ surface: staffSurface });

export const totpVerifySchema = z.strictObject({
  surface: staffSurface,
  code: z.string().regex(/^\d{6}$/),
});
