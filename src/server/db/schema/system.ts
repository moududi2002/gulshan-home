import { sql } from "drizzle-orm";
import { index, integer, jsonb, pgTable, primaryKey, text, uuid } from "drizzle-orm/pg-core";
import { createdAt, id, inet, tz, updatedAt } from "./_shared";
import { outboxStatus } from "./enums";
import { users } from "./identity";

/**
 * Append-only audit trail (UPDATE and DELETE are blocked by a trigger).
 * `before` / `after` must have secrets and sensitive fields redacted by the writer.
 */
export const auditLogs = pgTable(
  "audit_logs",
  {
    id: id(),
    actorUserId: uuid("actor_user_id").references(() => users.id, { onDelete: "set null" }),
    actorRole: text("actor_role"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    before: jsonb("before").$type<Record<string, unknown>>(),
    after: jsonb("after").$type<Record<string, unknown>>(),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    requestId: text("request_id"),
    createdAt: createdAt(),
  },
  (t) => [
    index("audit_logs_target_idx").on(t.targetType, t.targetId, t.createdAt.desc()),
    index("audit_logs_actor_idx").on(t.actorUserId, t.createdAt.desc()),
    index("audit_logs_action_idx").on(t.action, t.createdAt.desc()),
  ],
);

/**
 * Transactional outbox: domain events written in the same transaction as the change,
 * delivered by the worker (SMS, notifications, SLA timers). Nothing gets lost on a crash.
 */
export const outboxEvents = pgTable(
  "outbox_events",
  {
    id: id(),
    eventType: text("event_type").notNull(),
    aggregateType: text("aggregate_type").notNull(),
    aggregateId: text("aggregate_id").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    status: outboxStatus("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    availableAt: tz("available_at").notNull().defaultNow(),
    lockedAt: tz("locked_at"),
    processedAt: tz("processed_at"),
    lastError: text("last_error"),
    createdAt: createdAt(),
  },
  (t) => [
    index("outbox_events_pending_idx")
      .on(t.availableAt)
      .where(sql`${t.status} = 'pending'`),
    index("outbox_events_aggregate_idx").on(t.aggregateType, t.aggregateId),
  ],
);

/** Key-value business settings (operating hours, SLA timers, refund limits). Changes are audited. */
export const systemSettings = pgTable("system_settings", {
  key: text("key").primaryKey(),
  value: jsonb("value").notNull(),
  description: text("description"),
  updatedBy: uuid("updated_by").references(() => users.id, { onDelete: "set null" }),
  updatedAt: updatedAt(),
});

/**
 * Fixed-window rate-limit counters, shared by every app instance through PostgreSQL.
 * Keys look like `otp:verify:ip:203.0.113.5`. Old windows are pruned by the worker.
 * (Can move to Redis later without changing callers.)
 */
export const rateLimits = pgTable(
  "rate_limits",
  {
    key: text("key").notNull(),
    windowStart: tz("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.key, t.windowStart] }), index("rate_limits_window_idx").on(t.windowStart)],
);
