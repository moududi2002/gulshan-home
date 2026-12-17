import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, timestamps, tz } from "./_shared";
import { products } from "./catalog";
import { notificationChannel, notificationStatus, reviewStatus, ticketPriority, ticketStatus } from "./enums";
import { users } from "./identity";
import { orders } from "./orders";

/** Product reviews, only from customers who received the product (checked in the service). */
export const reviews = pgTable(
  "reviews",
  {
    id: id(),
    productId: uuid("product_id")
      .notNull()
      .references(() => products.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    rating: smallint("rating").notNull(),
    title: text("title"),
    body: text("body"),
    status: reviewStatus("status").notNull().default("pending"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("reviews_user_product_uq").on(t.userId, t.productId),
    index("reviews_product_published_idx")
      .on(t.productId, t.createdAt.desc())
      .where(sql`${t.status} = 'published'`),
    check("reviews_rating", sql`${t.rating} between 1 and 5`),
  ],
);

/** Outgoing SMS / email / in-app messages, created by the outbox worker from domain events. */
export const notifications = pgTable(
  "notifications",
  {
    id: id(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    channel: notificationChannel("channel").notNull(),
    templateKey: text("template_key").notNull(),
    /** Phone or email the message goes to. Not shown in lists without masking. */
    recipient: text("recipient"),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull().default({}),
    status: notificationStatus("status").notNull().default("queued"),
    attempts: integer("attempts").notNull().default(0),
    /** Prevents sending the same message twice for one event. */
    dedupeKey: text("dedupe_key").notNull(),
    providerMessageId: text("provider_message_id"),
    lastError: text("last_error"),
    sentAt: tz("sent_at"),
    readAt: tz("read_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("notifications_dedupe_uq").on(t.dedupeKey),
    index("notifications_user_inapp_idx")
      .on(t.userId, t.createdAt.desc())
      .where(sql`${t.channel} = 'in_app'`),
    index("notifications_queued_idx")
      .on(t.createdAt)
      .where(sql`${t.status} = 'queued'`),
  ],
);

export const supportTickets = pgTable(
  "support_tickets",
  {
    id: id(),
    ticketNo: text("ticket_no").notNull(),
    userId: uuid("user_id").references(() => users.id, { onDelete: "set null" }),
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
    category: text("category").notNull(),
    subject: text("subject").notNull(),
    status: ticketStatus("status").notNull().default("open"),
    priority: ticketPriority("priority").notNull().default("normal"),
    escalationLevel: smallint("escalation_level").notNull().default(0),
    assignedTo: uuid("assigned_to").references(() => users.id, { onDelete: "set null" }),
    resolvedAt: tz("resolved_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("support_tickets_ticket_no_uq").on(t.ticketNo),
    index("support_tickets_status_idx").on(t.status, t.priority, t.createdAt),
    index("support_tickets_user_idx").on(t.userId, t.createdAt.desc()),
    index("support_tickets_order_idx").on(t.orderId),
    check("support_tickets_escalation", sql`${t.escalationLevel} between 0 and 3`),
  ],
);

export const ticketMessages = pgTable(
  "ticket_messages",
  {
    id: id(),
    ticketId: uuid("ticket_id")
      .notNull()
      .references(() => supportTickets.id, { onDelete: "cascade" }),
    authorId: uuid("author_id").references(() => users.id, { onDelete: "set null" }),
    body: text("body").notNull(),
    /** Staff-only notes, never shown to the customer. */
    isInternal: boolean("is_internal").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("ticket_messages_ticket_idx").on(t.ticketId, t.createdAt)],
);
