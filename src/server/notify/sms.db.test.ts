import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { SmsDeliveryError, type SmsSender } from "../auth/sms";
import { closeDb } from "../db/client";
import { notifications } from "../db/schema";
import { seedReferenceData } from "../db/seed/seed";
import { openTestDb, testPhone } from "../db/test/helpers";
import { deliverQueuedSms, MAX_SMS_ATTEMPTS, queueSms } from "./sms";

const { db, pool } = openTestDb();

// Each test starts its clock just after the real one (created_at uses the real clock).
let now = new Date();
const later = (seconds: number) => (now = new Date(now.getTime() + seconds * 1000));

type Sent = { to: string; text: string; ref?: string };
function fakeSender(behaviour: (n: number) => "ok" | "retry" | "reject"): SmsSender & { sent: Sent[] } {
  const sent: Sent[] = [];
  let calls = 0;
  return {
    sent,
    async send(to, text, ref) {
      const b = behaviour(++calls);
      if (b === "retry") throw new SmsDeliveryError("ZendSMS rejected the message (HTTP 429)", true);
      if (b === "reject") throw new SmsDeliveryError("ZendSMS rejected the message (HTTP 401)", false);
      sent.push({ to, text, ref });
      return { providerMessageId: `zm-${calls}` };
    },
  };
}

async function queued(templateKey = "order_cancelled") {
  const key = `test:${crypto.randomUUID()}`;
  const phone = testPhone();
  await queueSms(db, {
    userId: null,
    recipient: phone,
    templateKey,
    payload: { orderNo: "GH-261218-0042" },
    dedupeKey: key,
  });
  const [row] = await db.select().from(notifications).where(eq(notifications.dedupeKey, key));
  return { row, phone, key };
}
const reload = async (id: string) =>
  (await db.select().from(notifications).where(eq(notifications.id, id)))[0];

beforeAll(async () => {
  await seedReferenceData(db);
  // SMS queued by other test files are not ours to send.
  await db
    .update(notifications)
    .set({ status: "failed", lastError: "test_cleanup" })
    .where(eq(notifications.status, "queued"));
});
beforeEach(() => {
  now = new Date(Date.now() + 1000);
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("SMS queue", () => {
  it("sends once, with the rendered text, and records the gateway's id", async () => {
    const { row, phone, key } = await queued();
    // The same event queued again is ignored (dedupe key).
    await queueSms(db, {
      userId: null,
      recipient: phone,
      templateKey: "order_cancelled",
      payload: {},
      dedupeKey: key,
    });
    const sender = fakeSender(() => "ok");
    await deliverQueuedSms(db, sender, later(1));
    expect(sender.sent).toEqual([
      { to: phone, text: "Gulshan Home: order GH-261218-0042 has been cancelled.", ref: row.id },
    ]);
    expect(await reload(row.id)).toMatchObject({ status: "sent", attempts: 1, providerMessageId: "zm-1" });
    await deliverQueuedSms(db, sender, later(600));
    expect(sender.sent).toHaveLength(1);
  });

  it("retries with backoff when the gateway asks, and gives up after the last attempt", async () => {
    const { row } = await queued();
    const sender = fakeSender(() => "retry");
    await deliverQueuedSms(db, sender, later(1));
    expect(await reload(row.id)).toMatchObject({ status: "queued", attempts: 1 });
    // Not due again before the backoff ends.
    await deliverQueuedSms(db, sender, later(5));
    expect((await reload(row.id)).attempts).toBe(1);
    // Waits of 30s, 1m, 2m, 4m: 250s steps are always past the backoff.
    for (let i = 0; i < MAX_SMS_ATTEMPTS; i++) await deliverQueuedSms(db, sender, later(250));
    const last = await reload(row.id);
    expect(last).toMatchObject({ status: "failed", attempts: MAX_SMS_ATTEMPTS });
    expect(last.lastError).toContain("429");
  });

  it("fails at once on a permanent refusal", async () => {
    const { row } = await queued();
    await deliverQueuedSms(
      db,
      fakeSender(() => "reject"),
      later(1),
    );
    expect(await reload(row.id)).toMatchObject({ status: "failed", attempts: 1 });
  });

  it("records 'not configured' instead of pretending, and drops stale messages", async () => {
    const a = await queued();
    await deliverQueuedSms(db, null, later(1));
    expect(await reload(a.row.id)).toMatchObject({ status: "failed", lastError: "sms_not_configured" });

    const b = await queued("delivery_code");
    const sender = fakeSender(() => "ok");
    await deliverQueuedSms(db, sender, later(31 * 60));
    expect(await reload(b.row.id)).toMatchObject({ status: "failed", lastError: "expired_before_sending" });
    expect(sender.sent).toHaveLength(0);
  });

  it("refuses to queue a template that does not exist", async () => {
    await expect(
      queueSms(db, {
        userId: null,
        recipient: testPhone(),
        templateKey: "nope",
        payload: {},
        dedupeKey: "x:nope",
      }),
    ).rejects.toThrow(/unknown SMS template/);
  });
});
