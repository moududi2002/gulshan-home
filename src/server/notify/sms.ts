import { and, eq, inArray, sql } from "drizzle-orm";
import type { Database, DbOrTx } from "../db/client";
import { notifications } from "../db/schema";
import { SmsDeliveryError, type SmsSender } from "../auth/sms";

/**
 * Customer SMS (ADR 0019). Messages are queued as `notifications` rows (channel = sms) in the
 * same transaction as the change that causes them, then sent by the worker:
 * - at least once, never twice for one event (dedupe key per event);
 * - retried with backoff when the gateway is down or rate-limits us, failed after MAX_SMS_ATTEMPTS;
 * - dropped as failed when older than MAX_AGE (a delivery code from yesterday helps nobody);
 * - failed immediately with "sms_not_configured" when no gateway is set, so nothing is pretended.
 * Texts are plain ASCII English ("Tk", not "৳") so one message stays one SMS part.
 */

export const MAX_SMS_ATTEMPTS = 5;
const MAX_AGE_MINUTES = 30;

type Payload = Record<string, unknown>;

const tk = (paisa: unknown) => {
  const n = Number(paisa);
  if (!Number.isSafeInteger(n)) return "";
  const taka = Math.trunc(n / 100);
  const p = Math.abs(n % 100);
  return `Tk ${taka.toLocaleString("en-US")}${p ? `.${String(p).padStart(2, "0")}` : ""}`;
};

/** Message text per template. Unknown templates are not sent. */
const TEMPLATES: Record<string, (p: Payload) => string> = {
  order_placed: (p) =>
    `Gulshan Home: order ${p.orderNo} is placed. Total ${tk(p.totalPaisa)}. We will update you as it moves.`,
  payment_received: (p) =>
    `Gulshan Home: payment of ${tk(p.amountPaisa)} received for order ${p.orderNo}. Your order is placed.`,
  approval_needed: (p) =>
    `Gulshan Home: order ${p.orderNo} needs your answer about an item. Please open your order on our website.`,
  out_for_delivery: (p) => `Gulshan Home: order ${p.orderNo} is on the way to you.`,
  delivery_code: (p) =>
    `Gulshan Home: your delivery code for order ${p.orderNo} is ${p.code}. Give it to the rider only after you get your bags.`,
  delivery_failed: (p) =>
    `Gulshan Home: we could not deliver order ${p.orderNo}. Our team will contact you to arrange it.`,
  order_cancelled: (p) => `Gulshan Home: order ${p.orderNo} has been cancelled.`,
  refund_succeeded: (p) =>
    `Gulshan Home: a refund of ${tk(p.amountPaisa)} for order ${p.orderNo} is complete.`,
};

export function renderSms(templateKey: string, payload: Payload): string | null {
  const t = TEMPLATES[templateKey];
  return t ? t(payload) : null;
}

export async function queueSms(
  db: DbOrTx,
  input: {
    userId: string | null;
    recipient: string;
    templateKey: string;
    payload: Payload;
    dedupeKey: string;
  },
) {
  if (!TEMPLATES[input.templateKey]) throw new Error(`unknown SMS template ${input.templateKey}`);
  await db
    .insert(notifications)
    .values({
      userId: input.userId,
      channel: "sms",
      templateKey: input.templateKey,
      recipient: input.recipient,
      payload: input.payload,
      status: "queued",
      dedupeKey: input.dedupeKey,
    })
    .onConflictDoNothing({ target: notifications.dedupeKey });
}

/**
 * Claims due SMS rows (SKIP LOCKED, so workers never share one) and marks the attempt by
 * bumping `attempts` and `updated_at`; the backoff (30s, 1m, 2m, 4m) then keeps other workers
 * off the row until the next try.
 */
async function claimDue(db: Database, now: Date, limit: number) {
  return db
    .update(notifications)
    .set({ attempts: sql`${notifications.attempts} + 1`, updatedAt: now })
    .where(
      inArray(
        notifications.id,
        db
          .select({ id: notifications.id })
          .from(notifications)
          .where(
            and(
              eq(notifications.channel, "sms"),
              eq(notifications.status, "queued"),
              sql`(${notifications.attempts} = 0 or ${notifications.updatedAt} <= ${now}::timestamptz
                   - make_interval(secs => 30 * power(2, greatest(${notifications.attempts} - 1, 0))))`,
            ),
          )
          .orderBy(notifications.createdAt)
          .limit(limit)
          .for("update", { skipLocked: true }),
      ),
    )
    .returning();
}

export async function deliverQueuedSms(
  db: Database,
  sender: SmsSender | null,
  now = new Date(),
  limit = 50,
): Promise<{ sent: number; retried: number; failed: number }> {
  const out = { sent: 0, retried: 0, failed: 0 };
  const fail = async (id: string, lastError: string) => {
    await db.update(notifications).set({ status: "failed", lastError }).where(eq(notifications.id, id));
    out.failed++;
  };
  for (const n of await claimDue(db, now, limit)) {
    const text = renderSms(n.templateKey, n.payload);
    if (!sender) {
      await fail(n.id, "sms_not_configured");
      continue;
    }
    if (!text || !n.recipient) {
      await fail(n.id, "no_template_or_recipient");
      continue;
    }
    if (now.getTime() - n.createdAt.getTime() > MAX_AGE_MINUTES * 60_000) {
      await fail(n.id, "expired_before_sending");
      continue;
    }
    try {
      const r = await sender.send(n.recipient, text, n.id);
      await db
        .update(notifications)
        .set({ status: "sent", sentAt: now, providerMessageId: r.providerMessageId ?? null, lastError: null })
        .where(eq(notifications.id, n.id));
      out.sent++;
    } catch (err) {
      const retryable = err instanceof SmsDeliveryError ? err.retryable : true;
      const message = (err instanceof SmsDeliveryError ? err.reason : String(err)).slice(0, 500);
      if (!retryable || n.attempts >= MAX_SMS_ATTEMPTS) {
        await fail(n.id, message);
      } else {
        await db.update(notifications).set({ lastError: message }).where(eq(notifications.id, n.id));
        out.retried++;
      }
    }
  }
  return out;
}
