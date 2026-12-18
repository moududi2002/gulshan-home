import { z } from "zod";
import { getDb } from "@/server/db/client";
import { serverEnv } from "@/server/env";
import { handle } from "@/server/http/handler";
import { getPaystationGateway, verifyOrderPayment } from "@/server/modules/payments/paystation.service";

/**
 * GET: PayStation sends the customer's browser here after paying. The query string is not
 * trusted (anyone can type it): only our order id is read, and the payment is confirmed with
 * PayStation's status API before anything changes. Then the customer sees their order.
 */
/** A redirect whose headers can still be added to (Response.redirect's are immutable). */
const seeOther = (to: URL) =>
  new Response(null, { status: 303, headers: { location: to.toString(), "cache-control": "no-store" } });

export const GET = handle(async (req) => {
  const site = serverEnv().NEXT_PUBLIC_SITE_URL;
  const orderId = new URL(req.url).searchParams.get("order");
  if (!orderId || !z.uuid().safeParse(orderId).success) {
    return seeOther(new URL("/account/orders", site));
  }
  let outcome: string;
  try {
    outcome = await verifyOrderPayment(getDb(), getPaystationGateway(), orderId);
  } catch (err) {
    console.error("[paystation] return verification failed", err instanceof Error ? err.message : err);
    outcome = "pending";
  }
  const to = new URL(`/account/orders/${orderId}`, site);
  const note =
    outcome === "paid" || outcome === "already_paid" ? "paid" : outcome === "failed" ? "failed" : "pending";
  to.searchParams.set("payment", note);
  return seeOther(to);
});
