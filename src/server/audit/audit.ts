import type { DbOrTx } from "../db/client";
import { auditLogs } from "../db/schema";

export type AuditEntry = {
  action: string;
  actorUserId?: string | null;
  actorRole?: string | null;
  targetType?: string | null;
  targetId?: string | null;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

const SENSITIVE_KEYS = /(code|otp|token|secret|password|pin|hash|pepper)/i;

/** Replaces values of sensitive-looking keys so they can never reach the audit log. */
export function redact(obj: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!obj) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (SENSITIVE_KEYS.test(k)) out[k] = "[redacted]";
    else if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof Date)) {
      out[k] = redact(v as Record<string, unknown>);
    } else out[k] = v;
  }
  return out;
}

/** Appends one audit record. Call inside the same transaction as the change it describes. */
export async function writeAudit(db: DbOrTx, entry: AuditEntry) {
  await db.insert(auditLogs).values({
    ...entry,
    before: redact(entry.before),
    after: redact(entry.after),
    userAgent: entry.userAgent?.slice(0, 400) ?? null,
  });
}
