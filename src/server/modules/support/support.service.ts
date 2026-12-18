import { randomInt } from "node:crypto";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { type Principal, requirePermission } from "../../auth/authorize";
import type { Database, DbOrTx } from "../../db/client";
import { pgErrorOf } from "../../db/errors";
import { orders, outboxEvents, supportTickets, ticketMessages, users } from "../../db/schema";
import { AppError } from "../../http/errors";
import { consumeRateLimit } from "../../http/rate-limit";
import { type Actor, audit } from "../sourcing/sourcing.service";
import type { CreateTicketInput, TicketListQuery, UpdateTicketInput } from "./support.schema";

/** Tickets that still need someone to act. */
const ACTIVE = ["open", "in_progress", "pending_customer", "escalated"] as const;
/** No look-alike characters (0/O, 1/I/L), so a ticket number can be read out on the phone. */
const ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function ticketNo() {
  let s = "T-";
  for (let i = 0; i < 7; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

const notFound = () => new AppError("not_found", "We could not find that support request.");

// ---------- customer ----------

/** A customer opens a ticket, optionally about one of their own orders. */
export async function createTicket(db: Database, userId: string, input: CreateTicketInput, now = new Date()) {
  await consumeRateLimit(db, { key: `ticket:${userId}`, limit: 5, windowSeconds: 3600 }, now);
  if (input.orderId) {
    const [o] = await db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.id, input.orderId), eq(orders.userId, userId)));
    if (!o) throw new AppError("not_found", "We could not find that order.");
  }
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.transaction(async (tx) => {
        const [t] = await tx
          .insert(supportTickets)
          .values({
            ticketNo: ticketNo(),
            userId,
            orderId: input.orderId ?? null,
            category: input.category,
            subject: input.subject,
          })
          .returning({ id: supportTickets.id, ticketNo: supportTickets.ticketNo });
        await tx.insert(ticketMessages).values({ ticketId: t.id, authorId: userId, body: input.body });
        await tx.insert(outboxEvents).values({
          eventType: "support.ticket_opened",
          aggregateType: "support_ticket",
          aggregateId: t.id,
          payload: { ticketId: t.id },
        });
        return t;
      });
    } catch (e) {
      const pg = pgErrorOf(e);
      if (pg?.code === "23505" && pg.constraint === "support_tickets_ticket_no_uq" && attempt < 3) continue;
      throw e;
    }
  }
}

export async function listMyTickets(db: Database, userId: string) {
  return db
    .select({
      id: supportTickets.id,
      ticketNo: supportTickets.ticketNo,
      subject: supportTickets.subject,
      status: supportTickets.status,
      orderNo: orders.orderNo,
      createdAt: supportTickets.createdAt,
      updatedAt: supportTickets.updatedAt,
    })
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .where(eq(supportTickets.userId, userId))
    .orderBy(desc(supportTickets.updatedAt))
    .limit(100);
}

/** The customer's own ticket with the conversation. Internal staff notes are never included. */
export async function getMyTicket(db: Database, userId: string, id: string) {
  const [t] = await db
    .select({
      id: supportTickets.id,
      ticketNo: supportTickets.ticketNo,
      category: supportTickets.category,
      subject: supportTickets.subject,
      status: supportTickets.status,
      orderId: supportTickets.orderId,
      orderNo: orders.orderNo,
      createdAt: supportTickets.createdAt,
    })
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .where(and(eq(supportTickets.id, id), eq(supportTickets.userId, userId)));
  if (!t) throw notFound();
  const rows = await db
    .select({
      id: ticketMessages.id,
      body: ticketMessages.body,
      authorId: ticketMessages.authorId,
      createdAt: ticketMessages.createdAt,
    })
    .from(ticketMessages)
    .where(and(eq(ticketMessages.ticketId, id), eq(ticketMessages.isInternal, false)))
    .orderBy(asc(ticketMessages.createdAt), asc(ticketMessages.id));
  // Staff names stay private: the customer sees "Gulshan Home support".
  const messages = rows.map(({ authorId, ...m }) => ({ ...m, fromCustomer: authorId === userId }));
  return { ticket: t, messages };
}

/** A customer answers on their own ticket. A resolved ticket opens again; a closed one does not. */
export async function customerReply(
  db: Database,
  userId: string,
  id: string,
  body: string,
  now = new Date(),
) {
  await consumeRateLimit(db, { key: `ticket-reply:${userId}`, limit: 30, windowSeconds: 3600 }, now);
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select({ status: supportTickets.status })
      .from(supportTickets)
      .where(and(eq(supportTickets.id, id), eq(supportTickets.userId, userId)))
      .for("update");
    if (!t) throw notFound();
    if (t.status === "closed")
      throw new AppError("conflict", "This request is closed. Please open a new one.");
    await tx.insert(ticketMessages).values({ ticketId: id, authorId: userId, body });
    const status = t.status === "escalated" || t.status === "in_progress" ? t.status : "open";
    await tx
      .update(supportTickets)
      .set({ status, resolvedAt: null, updatedAt: now })
      .where(eq(supportTickets.id, id));
    return { status };
  });
}

// ---------- staff ----------

export async function listTickets(db: Database, principal: Principal, query: TicketListQuery) {
  requirePermission(principal, "support:manage");
  const conds = [
    query.status === "active"
      ? inArray(supportTickets.status, [...ACTIVE])
      : eq(supportTickets.status, query.status),
  ];
  if (query.q) {
    const like = `%${query.q.replace(/[%_\\]/g, "\\$&")}%`;
    conds.push(
      or(
        ilike(supportTickets.ticketNo, like),
        ilike(supportTickets.subject, like),
        ilike(orders.orderNo, like),
        ilike(users.phone, like),
      )!,
    );
  }
  const items = await db
    .select({
      id: supportTickets.id,
      ticketNo: supportTickets.ticketNo,
      subject: supportTickets.subject,
      category: supportTickets.category,
      status: supportTickets.status,
      priority: supportTickets.priority,
      escalationLevel: supportTickets.escalationLevel,
      orderNo: orders.orderNo,
      createdAt: supportTickets.createdAt,
      updatedAt: supportTickets.updatedAt,
    })
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .leftJoin(users, eq(users.id, supportTickets.userId))
    .where(and(...conds))
    .orderBy(
      sql`case ${supportTickets.priority} when 'urgent' then 0 when 'high' then 1 when 'normal' then 2 else 3 end`,
      asc(supportTickets.createdAt),
    )
    .limit(200);
  return { items };
}

/** Full ticket for staff: customer contact, order link and every message, internal notes included. */
export async function getTicket(db: Database, principal: Principal, id: string) {
  requirePermission(principal, "support:manage");
  const [t] = await db
    .select({
      id: supportTickets.id,
      ticketNo: supportTickets.ticketNo,
      category: supportTickets.category,
      subject: supportTickets.subject,
      status: supportTickets.status,
      priority: supportTickets.priority,
      escalationLevel: supportTickets.escalationLevel,
      orderId: supportTickets.orderId,
      orderNo: orders.orderNo,
      orderStatus: orders.status,
      userId: supportTickets.userId,
      customerName: users.name,
      customerPhone: users.phone,
      createdAt: supportTickets.createdAt,
      resolvedAt: supportTickets.resolvedAt,
    })
    .from(supportTickets)
    .leftJoin(orders, eq(orders.id, supportTickets.orderId))
    .leftJoin(users, eq(users.id, supportTickets.userId))
    .where(eq(supportTickets.id, id));
  if (!t) throw notFound();
  const messages = await db
    .select({
      id: ticketMessages.id,
      body: ticketMessages.body,
      isInternal: ticketMessages.isInternal,
      authorId: ticketMessages.authorId,
      authorName: users.name,
      createdAt: ticketMessages.createdAt,
    })
    .from(ticketMessages)
    .leftJoin(users, eq(users.id, ticketMessages.authorId))
    .where(eq(ticketMessages.ticketId, id))
    .orderBy(asc(ticketMessages.createdAt), asc(ticketMessages.id));
  return {
    ticket: t,
    messages: messages.map((m) => ({ ...m, fromCustomer: m.authorId !== null && m.authorId === t.userId })),
  };
}

async function lockTicket(tx: DbOrTx, id: string) {
  const [t] = await tx
    .select({
      status: supportTickets.status,
      assignedTo: supportTickets.assignedTo,
      escalationLevel: supportTickets.escalationLevel,
    })
    .from(supportTickets)
    .where(eq(supportTickets.id, id))
    .for("update");
  if (!t) throw notFound();
  return t;
}

/**
 * Staff writes on a ticket. A customer-visible reply moves it to "waiting for customer" and
 * tells the customer by SMS; an internal note changes nothing the customer sees.
 */
export async function staffReply(
  db: Database,
  actor: Actor,
  id: string,
  input: { body: string; internal: boolean },
  now = new Date(),
) {
  requirePermission(actor.principal, "support:manage");
  return db.transaction(async (tx) => {
    const t = await lockTicket(tx, id);
    if (t.status === "closed") throw new AppError("conflict", "This request is closed.");
    await tx.insert(ticketMessages).values({
      ticketId: id,
      authorId: actor.principal.userId,
      body: input.body,
      isInternal: input.internal,
    });
    const set: Partial<typeof supportTickets.$inferInsert> = { updatedAt: now };
    if (!t.assignedTo) set.assignedTo = actor.principal.userId;
    if (!input.internal) {
      if (t.status !== "escalated") set.status = "pending_customer";
      await tx.insert(outboxEvents).values({
        eventType: "support.staff_replied",
        aggregateType: "support_ticket",
        aggregateId: id,
        payload: { ticketId: id },
      });
    }
    await tx.update(supportTickets).set(set).where(eq(supportTickets.id, id));
    await audit(tx, actor, input.internal ? "support.note" : "support.reply", "support_ticket", id, {
      status: set.status ?? t.status,
    });
    return { status: set.status ?? t.status };
  });
}

/** Change status or priority, or escalate one level. Every change is audited. */
export async function updateTicket(
  db: Database,
  actor: Actor,
  id: string,
  input: UpdateTicketInput,
  now = new Date(),
) {
  requirePermission(actor.principal, "support:manage");
  return db.transaction(async (tx) => {
    const t = await lockTicket(tx, id);
    const set: Partial<typeof supportTickets.$inferInsert> = { updatedAt: now };
    if (input.escalate) {
      if (t.status === "closed") throw new AppError("conflict", "This request is closed.");
      if (t.escalationLevel >= 3) throw new AppError("conflict", "This request is already at the top level.");
      set.escalationLevel = t.escalationLevel + 1;
      set.status = "escalated";
    }
    if (input.status) {
      set.status = input.status;
      set.resolvedAt = input.status === "resolved" || input.status === "closed" ? now : null;
    }
    if (input.priority) set.priority = input.priority;
    if (!t.assignedTo) set.assignedTo = actor.principal.userId;
    const [row] = await tx.update(supportTickets).set(set).where(eq(supportTickets.id, id)).returning({
      status: supportTickets.status,
      priority: supportTickets.priority,
      escalationLevel: supportTickets.escalationLevel,
    });
    await audit(tx, actor, "support.update", "support_ticket", id, { from: t.status, ...row });
    return row;
  });
}
