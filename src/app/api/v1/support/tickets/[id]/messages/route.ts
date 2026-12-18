import { ticketMessageRoute } from "@/server/modules/support/staff-routes";

/** POST { body, internal }: reply to the customer (SMS tells them) or add an internal note. */
export const POST = ticketMessageRoute("support");
