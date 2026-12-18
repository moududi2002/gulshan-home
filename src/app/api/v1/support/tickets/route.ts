import { ticketListRoute } from "@/server/modules/support/staff-routes";

/** GET ?status=&q=: support requests, most urgent first (default: the ones still open). */
export const GET = ticketListRoute("support");
