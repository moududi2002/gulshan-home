import { z } from "zod";
import { handle, json, parseQuery } from "@/server/http/handler";
import { customerWith } from "@/server/modules/orders/customer-route";
import { listMyOrders } from "@/server/modules/orders/orders.query";

const query = z.strictObject({
  limit: z.coerce.number().int().min(1).max(50).default(20),
  before: z.uuid().optional(),
});

/** GET: the customer's orders, newest first. Page with `before=<last id>`. */
export const GET = handle(async (req) => {
  const { db, principal } = await customerWith(req, "order:read");
  return json(await listMyOrders(db, principal.userId, parseQuery(req, query)));
});
