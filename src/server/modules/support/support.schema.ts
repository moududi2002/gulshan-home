import { z } from "zod";

/** What a customer can ask about. Shown as a select on the contact form. */
export const TICKET_CATEGORIES = {
  order_issue: "A problem with an order",
  missing_item: "Missing or wrong item",
  quality: "Quality of a product",
  delivery: "Delivery",
  payment: "Payment or refund",
  account: "My account",
  other: "Something else",
} as const;
export type TicketCategory = keyof typeof TICKET_CATEGORIES;

const category = z.enum(Object.keys(TICKET_CATEGORIES) as [TicketCategory, ...TicketCategory[]]);
const body = z.string().trim().min(5, "Please write a few words.").max(4000);

export const createTicketInput = z.strictObject({
  category,
  subject: z.string().trim().min(3, "Please add a short subject.").max(120),
  body,
  orderId: z.uuid().nullish(),
});
export type CreateTicketInput = z.infer<typeof createTicketInput>;

export const customerReplyInput = z.strictObject({ body });

export const TICKET_STATUSES = [
  "open",
  "in_progress",
  "pending_customer",
  "escalated",
  "resolved",
  "closed",
] as const;
export const TICKET_PRIORITIES = ["low", "normal", "high", "urgent"] as const;

export const staffReplyInput = z.strictObject({ body, internal: z.boolean().default(false) });

export const updateTicketInput = z
  .strictObject({
    status: z.enum(["open", "in_progress", "pending_customer", "resolved", "closed"]).optional(),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    /** Raise to the next escalation level (at most 3); the status becomes "escalated". */
    escalate: z.literal(true).optional(),
  })
  .refine((v) => v.status || v.priority || v.escalate, "Nothing to change.");
export type UpdateTicketInput = z.infer<typeof updateTicketInput>;

export const ticketListQuery = z.strictObject({
  status: z.enum([...TICKET_STATUSES, "active"]).default("active"),
  q: z.string().trim().max(60).optional(),
});
export type TicketListQuery = z.infer<typeof ticketListQuery>;
