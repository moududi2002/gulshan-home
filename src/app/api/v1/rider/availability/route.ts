import { handle, json, parseJson } from "@/server/http/handler";
import { availabilityInput } from "@/server/modules/delivery/delivery.schema";
import { setOwnAvailability } from "@/server/modules/delivery/delivery.service";
import { staffWrite } from "@/server/modules/sourcing/staff-route";

/** POST { status: "available" | "offline" }: start or end the shift. */
export const POST = handle(async (req, meta) => {
  const { db, actor } = await staffWrite(req, meta, "rider");
  const { status } = await parseJson(req, availabilityInput);
  return json(await setOwnAvailability(db, actor.principal, status));
});
