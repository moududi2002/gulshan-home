import { getDb } from "@/server/db/client";
import { handle, json } from "@/server/http/handler";
import { AppError } from "@/server/http/errors";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { getPaystationGateway, handlePaystationIpn } from "@/server/modules/payments/paystation.service";

const MAX_BYTES = 8 * 1024;

/**
 * POST: PayStation's server-to-server notification (IPN). It is not signed, so it is only a
 * hint: the payment is confirmed with PayStation's status API. 2xx stops PayStation's retries;
 * 503 asks it to try again (gateway unreachable).
 */
export const POST = handle(async (req, meta) => {
  const db = getDb();
  await consumeRateLimit(db, {
    key: `ipn:paystation:${meta.ip ?? "unknown"}`,
    limit: 120,
    windowSeconds: 60,
  });
  const text = await req.text();
  if (text.length > MAX_BYTES) throw new AppError("bad_request", "Request body too large.");
  let body: unknown;
  // Documented as JSON; a form-encoded body is read too rather than lost.
  if ((req.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded")) {
    body = Object.fromEntries(new URLSearchParams(text));
  } else {
    try {
      body = JSON.parse(text);
    } catch {
      throw new AppError("bad_request", "Invalid JSON.");
    }
  }
  if (!body || typeof body !== "object" || Array.isArray(body))
    throw new AppError("bad_request", "Invalid body.");
  const r = await handlePaystationIpn(db, getPaystationGateway(), body as Record<string, unknown>);
  return json({ status: r.httpStatus === 200 ? "ok" : "retry" }, { status: r.httpStatus });
});
