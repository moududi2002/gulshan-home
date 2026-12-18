import { assertSameOrigin, handle, json, parseJson } from "@/server/http/handler";
import { ticketOwner } from "@/server/modules/support/customer-route";
import { createTicketInput } from "@/server/modules/support/support.schema";
import { createTicket, listMyTickets } from "@/server/modules/support/support.service";

/** GET: the signed-in customer's support requests, latest activity first. */
export const GET = handle(async (req) => {
  const { db, principal } = await ticketOwner(req);
  return json({ tickets: await listMyTickets(db, principal.userId) });
});

/** POST { category, subject, body, orderId? }: open a support request (5 per hour). */
export const POST = handle(async (req) => {
  assertSameOrigin(req);
  const { db, principal } = await ticketOwner(req);
  const input = await parseJson(req, createTicketInput);
  return json({ ticket: await createTicket(db, principal.userId, input) }, { status: 201 });
});
