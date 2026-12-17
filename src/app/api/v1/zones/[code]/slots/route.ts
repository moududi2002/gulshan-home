import { z } from "zod";
import { getDb } from "@/server/db/client";
import { handleWithParams, json, parseParam } from "@/server/http/handler";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { getSlots } from "@/server/modules/zones/zones.service";

const zoneCode = z.string().regex(/^[A-Z0-9_]{2,40}$/);

/** GET: bookable delivery slots for an area over the next few days. */
export const GET = handleWithParams<{ code: string }>(async (_req, meta, params) => {
  const code = parseParam(params.code, zoneCode);
  const db = getDb();
  await consumeRateLimit(db, { key: `zones:slots:ip:${meta.ip ?? "unknown"}`, limit: 60, windowSeconds: 60 });
  return json({ slots: await getSlots(db, code) });
});
