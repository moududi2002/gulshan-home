import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { locateQuery } from "@/server/modules/zones/address.schema";
import { locateZone } from "@/server/modules/zones/zones.service";

/** GET ?lat=&lng=: which delivery area a map point is in (`zone: null` when outside). */
export const GET = handle(async (req, meta) => {
  const { lat, lng } = parseQuery(req, locateQuery);
  const db = getDb();
  await consumeRateLimit(db, {
    key: `zones:locate:ip:${meta.ip ?? "unknown"}`,
    limit: 60,
    windowSeconds: 60,
  });
  return json({ zone: await locateZone(db, lat, lng) });
});
