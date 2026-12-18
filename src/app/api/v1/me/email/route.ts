import { z } from "zod";
import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { customerWith } from "@/server/modules/orders/customer-route";
import { requestEmailVerification } from "@/server/notify/email-verification";

const input = z.strictObject({ email: z.email().max(254) });

/** POST: sends a confirmation link to the email the customer wants receipts at. */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { db, principal } = await customerWith(req, "address:write");
  const { email } = await parseJson(req, input);
  await requestEmailVerification(db, principal.userId, email);
  return json({ ok: true }, { status: 202 });
});
