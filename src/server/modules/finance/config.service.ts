import { and, desc, eq, gt, isNull, lte, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import type { Database, DbOrTx, Transaction } from "../../db/client";
import { refundPolicies, riderPayRules, zonePricingRules, type PeakWindow } from "../../db/schema";
import { writeAudit } from "../../audit/audit";
import { AppError } from "../../http/errors";

/*
 * Centralised financial & operational configuration.
 * Reads: "which version was in force at time T". Writes: schedule a new version from an
 * effective date; the previous version is closed at that moment, nothing is overwritten.
 * Permission checks (settings:write) are applied by the API layer in the RBAC step.
 */

export type Actor = { userId: string; role: string };

type VersionTable = PgTable & {
  id: PgColumn;
  effectiveFrom: PgColumn;
  effectiveTo: PgColumn;
};

const activeAt = (t: VersionTable, at: Date): SQL =>
  and(lte(t.effectiveFrom, at), or(isNull(t.effectiveTo), gt(t.effectiveTo, at)))!;

// ---------- reads ----------

export async function getZonePricingAt(db: DbOrTx, zoneId: string, at = new Date()) {
  const [row] = await db
    .select()
    .from(zonePricingRules)
    .where(and(eq(zonePricingRules.zoneId, zoneId), activeAt(zonePricingRules, at)))
    .limit(1);
  return row ?? null;
}

/** Zone-specific rider rule if one exists, else the all-zones rule. */
export async function getRiderPayRuleAt(db: DbOrTx, zoneId: string | null, at = new Date()) {
  const rows = await db
    .select()
    .from(riderPayRules)
    .where(
      and(
        zoneId
          ? or(eq(riderPayRules.zoneId, zoneId), isNull(riderPayRules.zoneId))
          : isNull(riderPayRules.zoneId),
        activeAt(riderPayRules, at),
      ),
    );
  return rows.find((r) => r.zoneId !== null) ?? rows[0] ?? null;
}

export async function getRefundPolicyAt(db: DbOrTx, at = new Date()) {
  const [row] = await db.select().from(refundPolicies).where(activeAt(refundPolicies, at)).limit(1);
  return row ?? null;
}

/** Full version history of one scope, newest first (for the admin history view). */
export async function getZonePricingHistory(db: DbOrTx, zoneId: string) {
  return db
    .select()
    .from(zonePricingRules)
    .where(eq(zonePricingRules.zoneId, zoneId))
    .orderBy(desc(zonePricingRules.effectiveFrom));
}

// ---------- writes ----------

type ScheduleCommon = { effectiveFrom?: Date; reason: string };

/**
 * Shared scheduling logic. Inside one transaction, locked per scope:
 * - effective date may not be in the past (history is never rewritten);
 * - a later version must not already be scheduled (cancel it first);
 * - the version in force at the effective date is closed at that moment;
 * - the new version is inserted with supersedes_id, and the change is audited.
 */
async function scheduleVersion<Row extends { id: string; effectiveFrom: Date; effectiveTo: Date | null }>(
  db: Database,
  opts: {
    kind: string;
    lockKey: string;
    table: VersionTable;
    scope: SQL | undefined;
    actor: Actor;
    common: ScheduleCommon;
    now: Date;
    insert: (tx: Transaction, supersedesId: string | null, effectiveFrom: Date) => Promise<Row>;
    auditTarget: string;
  },
): Promise<Row> {
  const reason = opts.common.reason.trim();
  if (reason.length < 3 || reason.length > 500) {
    throw new AppError(
      "bad_request",
      "A reason (3–500 characters) is required for every configuration change.",
    );
  }
  const effectiveFrom = opts.common.effectiveFrom ?? opts.now;
  if (effectiveFrom.getTime() < opts.now.getTime() - 60_000) {
    throw new AppError("bad_request", "The effective date cannot be in the past.");
  }

  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${opts.lockKey}))`);
    const t = opts.table;

    const later = await tx
      .select({ id: t.id })
      .from(t)
      .where(
        and(
          opts.scope,
          gt(t.effectiveFrom, effectiveFrom),
          // Cancelled versions (empty window) do not block.
          sql`(${t.effectiveTo} is null or ${t.effectiveTo} <> ${t.effectiveFrom})`,
        ),
      )
      .limit(1);
    if (later.length > 0) {
      throw new AppError(
        "conflict",
        "A later version is already scheduled. Cancel it before scheduling another.",
      );
    }

    const [current] = (await tx
      .select()
      .from(t)
      .where(and(opts.scope, activeAt(t, effectiveFrom)))
      .limit(1)) as unknown as Row[];

    if (current) {
      if (current.effectiveFrom.getTime() === effectiveFrom.getTime()) {
        throw new AppError("conflict", "A version already starts at this exact time.");
      }
      await tx
        .update(t)
        .set({ effectiveTo: effectiveFrom } as never)
        .where(eq(t.id, current.id));
    }

    const created = await opts.insert(tx, current?.id ?? null, effectiveFrom);
    await writeAudit(tx, {
      action: `config.${opts.kind}.scheduled`,
      actorUserId: opts.actor.userId,
      actorRole: opts.actor.role,
      targetType: opts.auditTarget,
      targetId: created.id,
      before: current ? { ...current } : null,
      after: { ...created, reason },
    });
    return created;
  });
}

export type ZonePricingValues = {
  deliveryFeePaisa: number;
  freeDeliveryMinSubtotalPaisa: number | null;
  smallOrderBelowSubtotalPaisa: number | null;
  smallOrderFeePaisa: number;
  minOrderSubtotalPaisa: number;
  codMaxOrderTotalPaisa: number | null;
};

export function scheduleZonePricing(
  db: Database,
  actor: Actor,
  zoneId: string,
  values: ZonePricingValues,
  common: ScheduleCommon,
  now = new Date(),
) {
  return scheduleVersion(db, {
    kind: "zone_pricing",
    lockKey: `config:zone_pricing:${zoneId}`,
    table: zonePricingRules,
    scope: eq(zonePricingRules.zoneId, zoneId),
    actor,
    common,
    now,
    auditTarget: "zone_pricing_rule",
    insert: async (tx, supersedesId, effectiveFrom) => {
      const [row] = await tx
        .insert(zonePricingRules)
        .values({
          ...values,
          zoneId,
          supersedesId,
          effectiveFrom,
          reason: common.reason.trim(),
          createdBy: actor.userId,
        })
        .returning();
      return row;
    },
  });
}

export type RiderPayValues = {
  basePerDeliveryPaisa: number;
  distanceIncludedM: number;
  distanceRatePerKmPaisa: number;
  peakWindows: PeakWindow[];
  peakBonusPaisa: number;
};

export function scheduleRiderPayRule(
  db: Database,
  actor: Actor,
  zoneId: string | null,
  values: RiderPayValues,
  common: ScheduleCommon,
  now = new Date(),
) {
  return scheduleVersion(db, {
    kind: "rider_pay",
    lockKey: `config:rider_pay:${zoneId ?? "all"}`,
    table: riderPayRules,
    scope: zoneId ? eq(riderPayRules.zoneId, zoneId) : isNull(riderPayRules.zoneId),
    actor,
    common,
    now,
    auditTarget: "rider_pay_rule",
    insert: async (tx, supersedesId, effectiveFrom) => {
      const [row] = await tx
        .insert(riderPayRules)
        .values({
          ...values,
          zoneId,
          supersedesId,
          effectiveFrom,
          reason: common.reason.trim(),
          createdBy: actor.userId,
        })
        .returning();
      return row;
    },
  });
}

export function scheduleRefundPolicy(
  db: Database,
  actor: Actor,
  values: { approvalThresholdPaisa: number },
  common: ScheduleCommon,
  now = new Date(),
) {
  return scheduleVersion(db, {
    kind: "refund_policy",
    lockKey: "config:refund_policy",
    table: refundPolicies,
    scope: undefined,
    actor,
    common,
    now,
    auditTarget: "refund_policy",
    insert: async (tx, supersedesId, effectiveFrom) => {
      const [row] = await tx
        .insert(refundPolicies)
        .values({
          ...values,
          supersedesId,
          effectiveFrom,
          reason: common.reason.trim(),
          createdBy: actor.userId,
        })
        .returning();
      return row;
    },
  });
}

/**
 * Cancels a zone pricing version that has not started yet and reopens the version it
 * would have replaced. Versions already in force can only be replaced, never cancelled.
 */
export async function cancelScheduledZonePricing(
  db: Database,
  actor: Actor,
  versionId: string,
  reason: string,
  now = new Date(),
) {
  return db.transaction(async (tx) => {
    const [v] = await tx.select().from(zonePricingRules).where(eq(zonePricingRules.id, versionId));
    if (!v) throw new AppError("not_found", "Version not found.");
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"config:zone_pricing:" + v.zoneId}))`);
    if (v.effectiveFrom <= now) throw new AppError("conflict", "This version is already in force.");
    if (v.effectiveTo && v.effectiveTo.getTime() === v.effectiveFrom.getTime()) {
      throw new AppError("conflict", "This version is already cancelled.");
    }
    await tx
      .update(zonePricingRules)
      .set({ effectiveTo: v.effectiveFrom })
      .where(eq(zonePricingRules.id, v.id));
    if (v.supersedesId) {
      await tx
        .update(zonePricingRules)
        .set({ effectiveTo: null })
        .where(eq(zonePricingRules.id, v.supersedesId));
    }
    await writeAudit(tx, {
      action: "config.zone_pricing.cancelled",
      actorUserId: actor.userId,
      actorRole: actor.role,
      targetType: "zone_pricing_rule",
      targetId: v.id,
      before: { ...v },
      after: { cancelled: true, reason },
    });
  });
}
