import { getDb } from "@/server/db/client";
import { handle, json } from "@/server/http/handler";
import { listZones } from "@/server/modules/zones/zones.service";

/** GET: delivery areas we serve (for the area picker). */
export const GET = handle(async () => json({ zones: await listZones(getDb()) }));
