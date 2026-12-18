import { and, asc, desc, eq, inArray, max, sql } from "drizzle-orm";
import { writeAudit } from "../../audit/audit";
import { authorize, type Principal, requirePermission } from "../../auth/authorize";
import { generateNumericCode, hmacSha256, safeEqualHex } from "../../auth/crypto";
import type { Database, DbOrTx } from "../../db/client";
import {
  codCollections,
  deliveryAssignments,
  deliveryPersonnel,
  notifications,
  orders,
  payments,
  riderEarnings,
  sourcingRequests,
  staffZones,
  stores,
  users,
} from "../../db/schema";
import { serverEnv } from "../../env";
import { uuidv7 } from "../../lib/uuid";
import { queueSms } from "../../notify/sms";
import type { RequestMeta } from "../../http/context";
import { AppError } from "../../http/errors";
import { recordRiderEarning } from "../finance/finance.service";
import { transitionOrder } from "../orders/transition.service";

/**
 * Delivery (ADR 0015): ops assign a rider to a packed order; the rider accepts, picks up the
 * bags, starts the trip, and either delivers with the customer's 4-digit code (and the cash
 * for COD) or reports a failed attempt. Each rider step moves the order through the state
 * machine in the same transaction. Ops reconcile the cash at shift end.
 */

export type StaffActor = { principal: Principal; meta?: RequestMeta };

const ACTIVE = ["assigned", "accepted", "picked_up", "out_for_delivery"] as const;
const MAX_OTP_ATTEMPTS = 5;
const otpHash = (assignmentId: string, code: string) =>
  hmacSha256(`delivery:${assignmentId}:${code}`, serverEnv().OTP_PEPPER);

function audit(
  tx: DbOrTx,
  actor: StaffActor,
  action: string,
  targetType: string,
  targetId: string,
  after: Record<string, unknown>,
) {
  return writeAudit(tx, {
    action,
    actorUserId: actor.principal.userId,
    actorRole: actor.principal.roles.join(","),
    targetType,
    targetId,
    after,
    ip: actor.meta?.ip ?? null,
    userAgent: actor.meta?.userAgent ?? null,
    requestId: actor.meta?.requestId ?? null,
  });
}

/** Phone shown as +880171****678: riders see the full number only while carrying the order. */
export const maskPhone = (p: string) => (p.length > 7 ? `${p.slice(0, 7)}****${p.slice(-3)}` : "****");

// ---------- ops ----------

/** Riders who work in a zone, with how many deliveries they are carrying now. */
export async function listZoneRiders(db: Database, principal: Principal, zoneId: string) {
  authorize(principal, "delivery:assign", { zoneId });
  const rows = await db
    .select({
      userId: deliveryPersonnel.userId,
      name: users.name,
      status: deliveryPersonnel.status,
      vehicleType: deliveryPersonnel.vehicleType,
      active: sql<number>`(select count(*) from ${deliveryAssignments} da
        where da.rider_id = ${deliveryPersonnel.userId}
        and da.status in ('assigned', 'accepted', 'picked_up', 'out_for_delivery'))::int`,
    })
    .from(deliveryPersonnel)
    .innerJoin(users, eq(users.id, deliveryPersonnel.userId))
    .innerJoin(
      staffZones,
      and(eq(staffZones.userId, deliveryPersonnel.userId), eq(staffZones.zoneId, zoneId)),
    )
    .where(inArray(deliveryPersonnel.status, ["available", "on_task", "offline"]))
    .orderBy(asc(deliveryPersonnel.status), asc(users.name));
  return { items: rows };
}

/**
 * Assigns a rider to a packed order (or a failed one for another attempt). A fresh 4-digit
 * code goes to the customer only; the database keeps just its hash.
 */
export async function assignRider(
  db: Database,
  actor: StaffActor,
  orderId: string,
  riderId: string,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [order] = await tx.select().from(orders).where(eq(orders.id, orderId)).for("update");
    if (!order) throw new AppError("not_found", "Not found.");
    authorize(actor.principal, "delivery:assign", { zoneId: order.zoneId });
    if (!["packed", "delivery_failed"].includes(order.status))
      throw new AppError("conflict", "Only a packed order (or a failed delivery) can get a rider.");
    const [rider] = await tx
      .select({ status: deliveryPersonnel.status })
      .from(deliveryPersonnel)
      .innerJoin(
        staffZones,
        and(eq(staffZones.userId, deliveryPersonnel.userId), eq(staffZones.zoneId, order.zoneId)),
      )
      .where(eq(deliveryPersonnel.userId, riderId));
    if (!rider) throw new AppError("bad_request", "This rider does not work in the order's area.");
    if (rider.status === "suspended") throw new AppError("bad_request", "This rider is suspended.");
    const active = await tx.$count(
      deliveryAssignments,
      and(eq(deliveryAssignments.orderId, order.id), inArray(deliveryAssignments.status, [...ACTIVE])),
    );
    if (active > 0) throw new AppError("conflict", "This order already has a rider.");
    const [{ last }] = await tx
      .select({ last: max(deliveryAssignments.attemptNo) })
      .from(deliveryAssignments)
      .where(eq(deliveryAssignments.orderId, order.id));

    const code = generateNumericCode(4);
    const reattempt = order.status === "delivery_failed";
    const assignmentId = uuidv7(now.getTime());
    const [a] = await tx
      .insert(deliveryAssignments)
      .values({
        id: assignmentId,
        orderId: order.id,
        riderId,
        attemptNo: (last ?? 0) + 1,
        // On a re-attempt the bags are already with us: no store pickup.
        status: reattempt ? "picked_up" : "assigned",
        assignedBy: actor.principal.userId,
        assignedAt: now,
        pickedUpAt: reattempt ? now : null,
        deliveryOtpHash: otpHash(assignmentId, code),
      })
      .returning();
    // The code reaches only the customer: in-app, and by SMS to the account's phone.
    await tx.insert(notifications).values({
      userId: order.userId,
      channel: "in_app",
      templateKey: "delivery_code",
      payload: { orderId: order.id, orderNo: order.orderNo, code },
      status: "sent",
      sentAt: now,
      dedupeKey: `delivery_code:${a.id}`,
    });
    const [customer] = await tx.select({ phone: users.phone }).from(users).where(eq(users.id, order.userId));
    if (customer)
      await queueSms(tx, {
        userId: order.userId,
        recipient: customer.phone,
        templateKey: "delivery_code",
        payload: { orderId: order.id, orderNo: order.orderNo, code },
        dedupeKey: `sms:delivery_code:${a.id}`,
      });
    if (!reattempt)
      await transitionOrder(
        tx,
        { kind: "staff", principal: actor.principal },
        order.id,
        { to: "delivery_assigned" },
        actor.meta,
        now,
      );
    await audit(tx, actor, "delivery.assigned", "delivery_assignment", a.id, {
      orderId: order.id,
      riderId,
      attemptNo: a.attemptNo,
    });
    const { deliveryOtpHash: _hidden, ...safe } = a;
    void _hidden;
    return safe;
  });
}

/** Ops close a rider's cash for one delivery; a difference needs a written reason. */
export async function reconcileCod(
  db: Database,
  actor: StaffActor,
  collectionId: string,
  input: { discrepancyReason?: string; dispute?: boolean },
  now = new Date(),
) {
  requirePermission(actor.principal, "cod:reconcile");
  return db.transaction(async (tx) => {
    const [c] = await tx
      .select()
      .from(codCollections)
      .where(eq(codCollections.id, collectionId))
      .for("update");
    if (!c) throw new AppError("not_found", "Not found.");
    if (c.status === "reconciled") throw new AppError("conflict", "Already reconciled.");
    const differs = c.collectedPaisa !== c.expectedPaisa;
    if (differs && !input.discrepancyReason)
      throw new AppError("bad_request", "The cash does not match: write what happened.", undefined, {
        expectedPaisa: c.expectedPaisa,
        collectedPaisa: c.collectedPaisa,
      });
    const [row] = await tx
      .update(codCollections)
      .set(
        input.dispute
          ? { status: "disputed", discrepancyReason: input.discrepancyReason ?? null }
          : {
              status: "reconciled",
              reconciledBy: actor.principal.userId,
              reconciledAt: now,
              discrepancyReason: input.discrepancyReason ?? null,
            },
      )
      .where(eq(codCollections.id, c.id))
      .returning();
    await audit(tx, actor, input.dispute ? "cod.disputed" : "cod.reconciled", "cod_collection", c.id, {
      expectedPaisa: c.expectedPaisa,
      collectedPaisa: c.collectedPaisa,
      reason: input.discrepancyReason ?? null,
    });
    return row;
  });
}

export async function listCodCollections(
  db: Database,
  principal: Principal,
  status?: "collected" | "reconciled" | "disputed",
) {
  requirePermission(principal, "cod:reconcile");
  const items = await db
    .select({
      id: codCollections.id,
      orderNo: orders.orderNo,
      riderId: codCollections.riderId,
      riderName: users.name,
      expectedPaisa: codCollections.expectedPaisa,
      collectedPaisa: codCollections.collectedPaisa,
      status: codCollections.status,
      collectedAt: codCollections.collectedAt,
      discrepancyReason: codCollections.discrepancyReason,
    })
    .from(codCollections)
    .innerJoin(orders, eq(orders.id, codCollections.orderId))
    .innerJoin(users, eq(users.id, codCollections.riderId))
    .where(status ? eq(codCollections.status, status) : undefined)
    .orderBy(desc(codCollections.collectedAt))
    .limit(500);
  return { items };
}

// ---------- rider ----------

async function lockOwnAssignment(tx: DbOrTx, principal: Principal, assignmentId: string) {
  const [a] = await tx
    .select()
    .from(deliveryAssignments)
    .where(eq(deliveryAssignments.id, assignmentId))
    .for("update");
  if (!a) throw new AppError("not_found", "Not found.");
  authorize(principal, "delivery:update", { assignedRiderIds: [a.riderId] });
  return a;
}

function expectStatus(a: { status: string }, allowed: string[], message: string) {
  if (!allowed.includes(a.status)) throw new AppError("conflict", message);
}

async function setRiderStatus(tx: DbOrTx, riderId: string) {
  const busy = await tx.$count(
    deliveryAssignments,
    and(eq(deliveryAssignments.riderId, riderId), inArray(deliveryAssignments.status, [...ACTIVE])),
  );
  await tx
    .update(deliveryPersonnel)
    .set({
      status: sql`case when ${deliveryPersonnel.status} = 'suspended' then 'suspended'::rider_status
      when ${busy} > 0 then 'on_task'::rider_status else 'available'::rider_status end`,
    })
    .where(eq(deliveryPersonnel.userId, riderId));
}

/** The rider's work list. Address and phone are given only for their own active deliveries. */
export async function listRiderAssignments(db: Database, principal: Principal, scope: "active" | "history") {
  requirePermission(principal, "delivery:update");
  const rows = await db
    .select({ a: deliveryAssignments, o: orders })
    .from(deliveryAssignments)
    .innerJoin(orders, eq(orders.id, deliveryAssignments.orderId))
    .where(
      and(
        eq(deliveryAssignments.riderId, principal.userId),
        scope === "active"
          ? inArray(deliveryAssignments.status, [...ACTIVE])
          : inArray(deliveryAssignments.status, ["delivered", "failed", "cancelled"]),
      ),
    )
    .orderBy(scope === "active" ? asc(deliveryAssignments.assignedAt) : desc(deliveryAssignments.assignedAt))
    .limit(scope === "active" ? 50 : 100);
  const orderIds = rows.map((r) => r.o.id);
  const pickups = orderIds.length
    ? await db
        .select({
          orderId: sourcingRequests.orderId,
          storeName: stores.name,
          storeAddress: stores.addressText,
          status: sourcingRequests.status,
          bagCount: sourcingRequests.bagCount,
        })
        .from(sourcingRequests)
        .innerJoin(stores, eq(stores.id, sourcingRequests.storeId))
        .where(
          and(
            inArray(sourcingRequests.orderId, orderIds),
            inArray(sourcingRequests.status, ["accepted", "preparing", "ready", "picked_up"]),
          ),
        )
    : [];
  return {
    items: rows.map(({ a, o }) => {
      const carrying = ["picked_up", "out_for_delivery"].includes(a.status);
      const active = (ACTIVE as readonly string[]).includes(a.status);
      const addr = o.addressSnapshot;
      return {
        id: a.id,
        status: a.status,
        attemptNo: a.attemptNo,
        orderNo: o.orderNo,
        slotStartsAt: o.slotStartsAt,
        slotEndsAt: o.slotEndsAt,
        // Cash to collect: the whole total for COD, nothing for prepaid orders.
        collectPaisa: o.paymentMethod === "cod" ? o.grandTotalPaisa : 0,
        customer: active
          ? {
              name: addr.recipientName,
              phone: carrying ? addr.recipientPhone : maskPhone(addr.recipientPhone),
              address: {
                road: addr.road,
                house: addr.house,
                flat: addr.flat ?? null,
                floor: addr.floor ?? null,
                landmark: addr.landmark ?? null,
                note: addr.deliveryNote ?? null,
                zoneCode: addr.zoneCode,
                lat: addr.lat ?? null,
                lng: addr.lng ?? null,
              },
            }
          : null,
        pickups: active
          ? pickups.filter((p) => p.orderId === o.id).map(({ orderId: _o, ...p }) => (void _o, p))
          : [],
      };
    }),
  };
}

export async function acceptAssignment(db: Database, actor: StaffActor, id: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const a = await lockOwnAssignment(tx, actor.principal, id);
    expectStatus(a, ["assigned"], "This delivery was already accepted.");
    await tx
      .update(deliveryAssignments)
      .set({ status: "accepted", acceptedAt: now })
      .where(eq(deliveryAssignments.id, a.id));
    await setRiderStatus(tx, a.riderId);
  });
}

/** Bags collected from every store of the order. */
export async function pickUpAssignment(db: Database, actor: StaffActor, id: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const a = await lockOwnAssignment(tx, actor.principal, id);
    expectStatus(a, ["assigned", "accepted"], "This delivery was already picked up.");
    const notReady = await tx.$count(
      sourcingRequests,
      and(
        eq(sourcingRequests.orderId, a.orderId),
        inArray(sourcingRequests.status, ["pending", "accepted", "preparing"]),
      ),
    );
    if (notReady > 0) throw new AppError("conflict", "Not every store has the bags ready yet.");
    await tx
      .update(deliveryAssignments)
      .set({ status: "picked_up", pickedUpAt: now, acceptedAt: a.acceptedAt ?? now })
      .where(eq(deliveryAssignments.id, a.id));
    await tx
      .update(sourcingRequests)
      .set({ status: "picked_up", pickedUpAt: now })
      .where(and(eq(sourcingRequests.orderId, a.orderId), eq(sourcingRequests.status, "ready")));
    await transitionOrder(
      tx,
      { kind: "rider", principal: actor.principal },
      a.orderId,
      { to: "picked_up" },
      actor.meta,
      now,
    );
    await setRiderStatus(tx, a.riderId);
  });
}

export async function startAssignment(db: Database, actor: StaffActor, id: string, now = new Date()) {
  await db.transaction(async (tx) => {
    const a = await lockOwnAssignment(tx, actor.principal, id);
    expectStatus(a, ["picked_up"], "Pick up the bags first.");
    await tx
      .update(deliveryAssignments)
      .set({ status: "out_for_delivery", outForDeliveryAt: now })
      .where(eq(deliveryAssignments.id, a.id));
    await transitionOrder(
      tx,
      { kind: "rider", principal: actor.principal },
      a.orderId,
      { to: "out_for_delivery" },
      actor.meta,
      now,
    );
  });
}

/**
 * Hands over the order: the customer's code must match (5 tries, then ops take over). For COD
 * the cash taken is recorded as said by the rider; ops reconcile it later.
 */
export async function deliverAssignment(
  db: Database,
  actor: StaffActor,
  id: string,
  input: { code: string; collectedPaisa?: number; distanceM?: number },
  now = new Date(),
) {
  const result = await db.transaction(async (tx) => {
    const a = await lockOwnAssignment(tx, actor.principal, id);
    expectStatus(a, ["out_for_delivery"], "Start the delivery first.");
    if (a.otpAttempts >= MAX_OTP_ATTEMPTS)
      throw new AppError("rate_limited", "Too many wrong codes. Call operations.", undefined, {
        reason: "otp_locked",
      });
    if (!a.deliveryOtpHash || !safeEqualHex(a.deliveryOtpHash, otpHash(a.id, input.code))) {
      await tx
        .update(deliveryAssignments)
        .set({ otpAttempts: sql`${deliveryAssignments.otpAttempts} + 1` })
        .where(eq(deliveryAssignments.id, a.id));
      return { wrongCode: true as const, left: MAX_OTP_ATTEMPTS - a.otpAttempts - 1 };
    }
    const [order] = await tx.select().from(orders).where(eq(orders.id, a.orderId));
    if (order.paymentMethod === "cod" && input.collectedPaisa === undefined)
      throw new AppError("bad_request", "Enter the cash you collected.");
    await tx
      .update(deliveryAssignments)
      .set({ status: "delivered", deliveredAt: now, proofType: "otp", distanceM: input.distanceM ?? null })
      .where(eq(deliveryAssignments.id, a.id));
    if (order.paymentMethod === "cod") {
      await tx.insert(codCollections).values({
        assignmentId: a.id,
        orderId: order.id,
        riderId: a.riderId,
        expectedPaisa: order.grandTotalPaisa,
        collectedPaisa: input.collectedPaisa!,
        collectedAt: now,
      });
      await tx
        .update(payments)
        .set({ status: "succeeded", verifiedAt: now })
        .where(
          and(eq(payments.orderId, order.id), eq(payments.provider, "cod"), eq(payments.status, "pending")),
        );
    }
    await transitionOrder(
      tx,
      { kind: "rider", principal: actor.principal },
      order.id,
      { to: "delivered" },
      actor.meta,
      now,
    );
    await tx.update(orders).set({ deliveredAt: now }).where(eq(orders.id, order.id));
    await setRiderStatus(tx, a.riderId);
    return { wrongCode: false as const, assignmentId: a.id };
  });
  if (result.wrongCode) {
    throw new AppError("bad_request", "The code is not right.", undefined, {
      reason: "wrong_code",
      attemptsLeft: Math.max(0, result.left),
    });
  }
  // Pay for the trip, with the rule in force at delivery time. Idempotent.
  return recordRiderEarning(db, result.assignmentId);
}

export async function failAssignment(
  db: Database,
  actor: StaffActor,
  id: string,
  input: { reason: "customer_unreachable" | "wrong_address" | "refused" | "other"; note?: string },
  now = new Date(),
) {
  await db.transaction(async (tx) => {
    const a = await lockOwnAssignment(tx, actor.principal, id);
    expectStatus(a, ["out_for_delivery"], "Only a delivery on the way can fail.");
    if (input.reason === "other" && !input.note) throw new AppError("bad_request", "Say what happened.");
    await tx
      .update(deliveryAssignments)
      .set({ status: "failed", failedAt: now, failureReason: input.reason, failureNote: input.note ?? null })
      .where(eq(deliveryAssignments.id, a.id));
    await transitionOrder(
      tx,
      { kind: "rider", principal: actor.principal },
      a.orderId,
      { to: "delivery_failed", reason: input.reason },
      actor.meta,
      now,
    );
    await setRiderStatus(tx, a.riderId);
  });
}

export async function setOwnAvailability(
  db: Database,
  principal: Principal,
  status: "available" | "offline",
) {
  requirePermission(principal, "delivery:update");
  const [r] = await db.select().from(deliveryPersonnel).where(eq(deliveryPersonnel.userId, principal.userId));
  if (!r) throw new AppError("not_found", "Not found.");
  if (r.status === "suspended") throw new AppError("forbidden", "Your account is suspended.");
  if (status === "offline") {
    const busy = await db.$count(
      deliveryAssignments,
      and(
        eq(deliveryAssignments.riderId, principal.userId),
        inArray(deliveryAssignments.status, [...ACTIVE]),
      ),
    );
    if (busy > 0) throw new AppError("conflict", "Finish your deliveries before going offline.");
  }
  await db.update(deliveryPersonnel).set({ status }).where(eq(deliveryPersonnel.userId, principal.userId));
  return { status };
}

export async function listOwnEarnings(db: Database, principal: Principal) {
  requirePermission(principal, "delivery:update");
  const items = await db
    .select({
      id: riderEarnings.id,
      orderNo: orders.orderNo,
      basePaisa: riderEarnings.basePaisa,
      distancePaisa: riderEarnings.distancePaisa,
      peakPaisa: riderEarnings.peakPaisa,
      bonusPaisa: riderEarnings.bonusPaisa,
      totalPaisa: riderEarnings.totalPaisa,
      status: riderEarnings.status,
      createdAt: riderEarnings.createdAt,
      paidAt: riderEarnings.paidAt,
    })
    .from(riderEarnings)
    .innerJoin(orders, eq(orders.id, riderEarnings.orderId))
    .where(eq(riderEarnings.riderId, principal.userId))
    .orderBy(desc(riderEarnings.createdAt))
    .limit(200);
  const totals = items.reduce(
    (t, e) => {
      if (e.status === "paid") t.paidPaisa += e.totalPaisa;
      else if (e.status !== "voided") t.unpaidPaisa += e.totalPaisa;
      return t;
    },
    { unpaidPaisa: 0, paidPaisa: 0 },
  );
  return { items, totals };
}
