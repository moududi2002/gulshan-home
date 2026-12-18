import { z } from "zod";
import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { consumeRateLimit } from "@/server/http/rate-limit";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { recordRiderLocation } from "@/server/modules/delivery/tracking.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

const locationInput = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000).nullable().optional(),
});

/** POST: the rider's phone reports where it is, while the rider carries the bags. */
export const POST = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await staffWrite(req, meta, "rider");
  await consumeRateLimit(db, { key: `loc:${actor.principal.userId}`, limit: 30, windowSeconds: 60 });
  const input = await parseJson(req, locationInput);
  return json(await recordRiderLocation(db, actor.principal, id, input));
});
