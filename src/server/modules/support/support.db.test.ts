import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as myTicketGet } from "@/app/api/v1/me/support/[id]/route";
import { POST as myReplyPost } from "@/app/api/v1/me/support/[id]/messages/route";
import { GET as myTicketsGet, POST as myTicketsPost } from "@/app/api/v1/me/support/route";
import { GET as opsTicketsGet } from "@/app/api/v1/ops/support/tickets/route";
import { POST as deskReplyPost } from "@/app/api/v1/support/tickets/[id]/messages/route";
import { GET as deskTicketGet, PATCH as deskTicketPatch } from "@/app/api/v1/support/tickets/[id]/route";
import { GET as deskTicketsGet } from "@/app/api/v1/support/tickets/route";
import { SESSION_COOKIE, type Surface } from "../../auth/policy";
import { createSession } from "../../auth/session.service";
import { closeDb } from "../../db/client";
import {
  auditLogs,
  notifications,
  orders,
  outboxEvents,
  roles,
  serviceZones,
  sessions,
  supportTickets,
  userRoles,
  users,
  zonePricingRules,
} from "../../db/schema";
import { seedReferenceData } from "../../db/seed/seed";
import { openTestDb, testPhone } from "../../db/test/helpers";
import { HANDLERS } from "../../worker/handlers";

const { db, pool } = openTestDb();
const ORIGIN = "https://gulshanhome.test";

async function user(role: string, surface: Surface, mfa = false) {
  const [u] = await db
    .insert(users)
    .values({ phone: testPhone(), name: `${role} person` })
    .returning();
  const [r] = await db.select().from(roles).where(eq(roles.key, role));
  await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  const s = await createSession(db, { userId: u.id, surface, ip: null, userAgent: null });
  if (mfa) await db.update(sessions).set({ mfaVerifiedAt: new Date() }).where(eq(sessions.id, s.sessionId));
  return { userId: u.id, phone: u.phone, cookie: `${SESSION_COOKIE}=${s.token}` };
}
const send = (method: string, cookie: string, body?: unknown, path = "/x") =>
  new Request(`${ORIGIN}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const get = (cookie: string, path = "/x") => new Request(`${ORIGIN}${path}`, { headers: { cookie } });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const read = async (res: Response) => (await res.json()) as Record<string, any>;

let zoneId: string;
let ruleId: string;
async function orderFor(userId: string) {
  const [o] = await db
    .insert(orders)
    .values({
      orderNo: `GH-T-${Math.random().toString(36).slice(2, 8)}`,
      userId,
      zoneId,
      status: "delivered",
      deliveryType: "asap",
      paymentMethod: "cod",
      addressSnapshot: {},
      pricingSnapshot: {},
      subtotalPaisa: 10_000,
      grandTotalPaisa: 10_000,
      zonePricingRuleId: ruleId,
      idempotencyKey: randomUUID(),
    } as typeof orders.$inferInsert)
    .returning({ id: orders.id });
  return o.id;
}

beforeAll(async () => {
  await seedReferenceData(db);
  [{ id: zoneId }] = await db.select().from(serviceZones).where(eq(serviceZones.code, "BANANI"));
  [{ id: ruleId }] = await db.select().from(zonePricingRules).where(eq(zonePricingRules.zoneId, zoneId));
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("support tickets", () => {
  it("runs a full conversation: customer opens, staff note and reply, customer answers, staff resolves", async () => {
    const cust = await user("customer", "shop");
    const desk = await user("support", "support");
    const orderId = await orderFor(cust.userId);

    const created = await myTicketsPost(
      send("POST", cust.cookie, {
        category: "missing_item",
        subject: "Eggs missing",
        body: "The eggs were not in my bags.",
        orderId,
      }),
    );
    expect(created.status).toBe(201);
    const { ticket } = await read(created);
    expect(ticket.ticketNo).toMatch(/^T-[2-9A-HJ-NP-Z]{7}$/);
    expect(
      await db.$count(
        outboxEvents,
        and(eq(outboxEvents.aggregateId, ticket.id), eq(outboxEvents.eventType, "support.ticket_opened")),
      ),
    ).toBe(1);

    // Staff list (default "needs action") shows it; search by ticket number and phone works.
    const list = await read(await deskTicketsGet(get(desk.cookie, `/x?q=${ticket.ticketNo}`)));
    expect(list.items.map((i: { id: string }) => i.id)).toEqual([ticket.id]);
    const byPhone = await read(await deskTicketsGet(get(desk.cookie, `/x?q=${cust.phone.slice(-6)}`)));
    expect(byPhone.items.some((i: { id: string }) => i.id === ticket.id)).toBe(true);

    // Internal note: customer never sees it, status unchanged, no SMS event.
    expect(
      (
        await deskReplyPost(
          send("POST", desk.cookie, { body: "Checked with store: eggs out of stock.", internal: true }),
          params(ticket.id),
        )
      ).status,
    ).toBe(201);
    const reply = await deskReplyPost(
      send("POST", desk.cookie, { body: "Sorry! We will refund the eggs today." }),
      params(ticket.id),
    );
    expect(await read(reply)).toEqual({ status: "pending_customer" });

    const mine = await read(await myTicketGet(get(cust.cookie), params(ticket.id)));
    expect(
      mine.messages.map((m: { body: string; fromCustomer: boolean }) => [m.fromCustomer, m.body]),
    ).toEqual([
      [true, "The eggs were not in my bags."],
      [false, "Sorry! We will refund the eggs today."],
    ]);
    expect(JSON.stringify(mine)).not.toContain("out of stock");
    expect(JSON.stringify(mine)).not.toContain("support person");

    const staffView = await read(await deskTicketGet(get(desk.cookie), params(ticket.id)));
    expect(staffView.messages).toHaveLength(3);
    expect(staffView.ticket).toMatchObject({ customerPhone: cust.phone, status: "pending_customer" });

    // The reply event sends the customer one SMS and one in-app note.
    const [ev] = await db
      .select()
      .from(outboxEvents)
      .where(
        and(eq(outboxEvents.aggregateId, ticket.id), eq(outboxEvents.eventType, "support.staff_replied")),
      );
    await HANDLERS["support.staff_replied"](db, ev, new Date());
    await HANDLERS["support.staff_replied"](db, ev, new Date());
    const notes = await db.select().from(notifications).where(eq(notifications.userId, cust.userId));
    expect(notes.map((n) => [n.channel, n.templateKey]).sort()).toEqual([
      ["in_app", "support_reply"],
      ["sms", "support_reply"],
    ]);

    // Customer answers → open again; staff escalates, then resolves; audit trail kept.
    expect(
      await read(
        await myReplyPost(send("POST", cust.cookie, { body: "Thank you, that is fine." }), params(ticket.id)),
      ),
    ).toEqual({ status: "open" });
    expect(
      (await read(await deskTicketPatch(send("PATCH", desk.cookie, { escalate: true }), params(ticket.id))))
        .ticket,
    ).toMatchObject({ status: "escalated", escalationLevel: 1 });
    expect(
      (await read(await deskTicketPatch(send("PATCH", desk.cookie, { status: "closed" }), params(ticket.id))))
        .ticket,
    ).toMatchObject({ status: "closed" });
    const [row] = await db.select().from(supportTickets).where(eq(supportTickets.id, ticket.id));
    expect(row.resolvedAt).not.toBeNull();
    expect(row.assignedTo).toBe(desk.userId);
    expect(await db.$count(auditLogs, eq(auditLogs.targetId, ticket.id))).toBe(4);

    // Closed: neither side can write any more.
    expect(
      (await myReplyPost(send("POST", cust.cookie, { body: "One more thing please" }), params(ticket.id)))
        .status,
    ).toBe(409);
    expect(
      (await deskReplyPost(send("POST", desk.cookie, { body: "Late reply here" }), params(ticket.id))).status,
    ).toBe(409);
  });

  it("keeps tickets private to their owner and to staff who handle support", async () => {
    const a = await user("customer", "shop");
    const b = await user("customer", "shop");
    const { ticket } = await read(
      await myTicketsPost(
        send("POST", a.cookie, { category: "account", subject: "Name", body: "Change my name" }),
      ),
    );
    expect((await myTicketGet(get(b.cookie), params(ticket.id))).status).toBe(404);
    expect(
      (await myReplyPost(send("POST", b.cookie, { body: "I am not the owner" }), params(ticket.id))).status,
    ).toBe(404);
    expect((await read(await myTicketsGet(get(b.cookie)))).tickets).toEqual([]);

    // Someone else's order cannot be attached.
    const otherOrder = await orderFor(a.userId);
    expect(
      (
        await myTicketsPost(
          send("POST", b.cookie, {
            category: "order_issue",
            subject: "Hmm",
            body: "Not my order",
            orderId: otherOrder,
          }),
        )
      ).status,
    ).toBe(404);

    // Ops agents lack support:manage; ops managers have it on the ops panel.
    const agent = await user("ops_agent", "ops");
    expect((await opsTicketsGet(get(agent.cookie))).status).toBe(403);
    const manager = await user("ops_manager", "ops", true);
    expect((await opsTicketsGet(get(manager.cookie))).status).toBe(200);
    // A customer session is not a staff session.
    expect((await deskTicketsGet(get(a.cookie))).status).toBe(401);
  });

  it("validates input and limits how many requests a customer opens", async () => {
    const c = await user("customer", "shop");
    expect(
      (await myTicketsPost(send("POST", c.cookie, { category: "nope", subject: "Hi", body: "x" }))).status,
    ).toBe(400);
    const ok = { category: "other", subject: "Question", body: "A question for you" };
    for (let i = 0; i < 5; i++) expect((await myTicketsPost(send("POST", c.cookie, ok))).status).toBe(201);
    expect((await myTicketsPost(send("POST", c.cookie, ok))).status).toBe(429);
  });
});
