import { ticketRoutes } from "@/server/modules/support/staff-routes";

/** GET: one request with every message. PATCH { status?, priority?, escalate? }: change it (audited). */
export const { GET, PATCH } = ticketRoutes("support");
