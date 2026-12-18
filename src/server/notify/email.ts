import { eq } from "drizzle-orm";
import type { Database, DbOrTx } from "../db/client";
import { notifications } from "../db/schema";
import { serverEnv } from "../env";
import { EmailDeliveryError, type EmailSender, smtpSender } from "../integrations/smtp";
import { claimDue } from "./queue";

/**
 * Email (ADR 0022). Same queue as SMS (`notifications`, channel = email): queued in the
 * transaction of the change, sent by the worker, one per event, retried with backoff, never
 * pretended when no mailbox is configured. Customer emails go only to an address the customer
 * proved is theirs (see email-verification.ts). Every value placed in HTML is escaped.
 */

export const MAX_EMAIL_ATTEMPTS = 6;
const MAX_AGE_HOURS = 24;

type Payload = Record<string, unknown>;
type Rendered = { subject: string; text: string; html: string };

const esc = (v: unknown) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!,
  );

const tk = (paisa: unknown) => {
  const n = Number(paisa);
  if (!Number.isSafeInteger(n)) return "";
  const p = Math.abs(n % 100);
  return `Tk ${Math.trunc(n / 100).toLocaleString("en-US")}${p ? `.${String(p).padStart(2, "0")}` : ""}`;
};

type Line = { name: string; label: string; quantity: number; lineTotalPaisa: number };
type Totals = {
  subtotalPaisa: number;
  discountPaisa: number;
  deliveryFeePaisa: number;
  smallOrderFeePaisa: number;
  roundingPaisa: number;
  grandTotalPaisa: number;
};

function layout(title: string, bodyHtml: string, footerText: string) {
  // Plain, table-free markup with inline styles: renders in every mail client.
  return `<!doctype html><html lang="en"><body style="margin:0;background:#FBF8F2;font-family:Inter,Arial,sans-serif;color:#1C1F1A">
<div style="max-width:560px;margin:0 auto;padding:24px">
<p style="font-family:Georgia,serif;font-size:20px;color:#1F5D3A;margin:0 0 16px">Gulshan Home</p>
<div style="background:#FFFFFF;border:1px solid #E7E2D8;border-radius:16px;padding:24px">
<h1 style="font-size:20px;margin:0 0 12px">${esc(title)}</h1>${bodyHtml}</div>
<p style="font-size:12px;color:#5B6157;margin:16px 0 0">${esc(footerText)}</p></div></body></html>`;
}

function receipt(p: Payload, heading: string, intro: string): Rendered {
  const lines = (Array.isArray(p.lines) ? p.lines : []) as Line[];
  const t = (p.totals ?? {}) as Totals;
  const rows: [string, number][] = [
    ["Items", t.subtotalPaisa],
    ...(t.discountPaisa ? ([["Discount", -t.discountPaisa]] as [string, number][]) : []),
    ["Delivery", t.deliveryFeePaisa],
    ...(t.smallOrderFeePaisa ? ([["Small order fee", t.smallOrderFeePaisa]] as [string, number][]) : []),
    ...(t.roundingPaisa ? ([["Rounding", t.roundingPaisa]] as [string, number][]) : []),
  ];
  const text = [
    intro,
    "",
    ...lines.map((l) => `${l.quantity} x ${l.name} (${l.label})  ${tk(l.lineTotalPaisa)}`),
    "",
    ...rows.map(([k, v]) => `${k}: ${tk(v)}`),
    `Total: ${tk(t.grandTotalPaisa)}`,
    "",
    `Order details: ${p.orderUrl}`,
  ].join("\n");
  const html = layout(
    heading,
    `<p style="margin:0 0 16px">${esc(intro)}</p>
<ul style="padding:0;margin:0 0 16px;list-style:none">${lines
      .map(
        (l) =>
          `<li style="display:flex;justify-content:space-between;padding:6px 0;border-bottom:1px solid #E7E2D8"><span>${esc(l.quantity)} × ${esc(l.name)} <span style="color:#5B6157">${esc(l.label)}</span></span><span>${esc(tk(l.lineTotalPaisa))}</span></li>`,
      )
      .join("")}</ul>
${rows.map(([k, v]) => `<p style="margin:2px 0;color:#5B6157">${esc(k)}: ${esc(tk(v))}</p>`).join("")}
<p style="margin:8px 0 16px;font-weight:600">Total: ${esc(tk(t.grandTotalPaisa))}</p>
<p style="margin:0"><a href="${esc(p.orderUrl)}" style="color:#1F5D3A">See your order</a></p>`,
    "You get this email because you added this address to your Gulshan Home account.",
  );
  return { subject: `${heading} · ${p.orderNo}`, text, html };
}

const TEMPLATES: Record<string, (p: Payload) => Rendered> = {
  verify_email: (p) => ({
    subject: "Confirm your email for Gulshan Home",
    text: `Confirm this email address for your Gulshan Home account:\n${p.link}\n\nThe link works for 24 hours. If you did not ask for this, ignore this email.`,
    html: layout(
      "Confirm your email",
      `<p>Confirm this email address for your Gulshan Home account. The link works for 24 hours.</p>
<p><a href="${esc(p.link)}" style="display:inline-block;background:#1F5D3A;color:#FFFFFF;padding:12px 20px;border-radius:10px;text-decoration:none">Confirm email</a></p>`,
      "If you did not ask for this, ignore this email.",
    ),
  }),
  order_receipt: (p) => receipt(p, "Order placed", `Thank you. Your order ${p.orderNo} is placed.`),
  order_delivered: (p) =>
    receipt(p, "Order delivered", `Your order ${p.orderNo} was delivered. These are the final amounts.`),
  refund_succeeded: (p) => ({
    subject: `Refund complete · ${p.orderNo}`,
    text: `A refund of ${tk(p.amountPaisa)} for order ${p.orderNo} is complete.\n${p.orderUrl}`,
    html: layout(
      "Refund complete",
      `<p>A refund of ${esc(tk(p.amountPaisa))} for order ${esc(p.orderNo)} is complete.</p><p><a href="${esc(p.orderUrl)}" style="color:#1F5D3A">See your order</a></p>`,
      "Gulshan Home",
    ),
  }),
  staff_alert: (p) => ({
    subject: `[Ops] ${p.title}`,
    text: `${p.title}\n\n${p.detail}\n\n${p.link}`,
    html: layout(
      String(p.title),
      `<p>${esc(p.detail)}</p><p><a href="${esc(p.link)}" style="color:#1F5D3A">Open in the ops panel</a></p>`,
      "Operations alert",
    ),
  }),
};

export function renderEmail(templateKey: string, payload: Payload): Rendered | null {
  const t = TEMPLATES[templateKey];
  return t ? t(payload) : null;
}

export async function queueEmail(
  db: DbOrTx,
  input: {
    userId: string | null;
    recipient: string;
    templateKey: string;
    payload: Payload;
    dedupeKey: string;
  },
) {
  if (!TEMPLATES[input.templateKey]) throw new Error(`unknown email template ${input.templateKey}`);
  await db
    .insert(notifications)
    .values({ ...input, channel: "email", status: "queued" })
    .onConflictDoNothing({ target: notifications.dedupeKey });
}

/** The configured mailbox, or null when email is off. */
export function getConfiguredEmailSender(): EmailSender | null {
  const env = serverEnv();
  if (env.EMAIL_PROVIDER !== "smtp") return null;
  return smtpSender({
    host: env.SMTP_HOST!,
    port: env.SMTP_PORT,
    user: env.SMTP_USER!,
    password: env.SMTP_PASSWORD!,
    from: env.EMAIL_FROM!,
  });
}

export async function deliverQueuedEmail(
  db: Database,
  sender: EmailSender | null,
  now = new Date(),
  limit = 20,
): Promise<{ sent: number; retried: number; failed: number }> {
  const out = { sent: 0, retried: 0, failed: 0 };
  const fail = async (id: string, lastError: string) => {
    await db.update(notifications).set({ status: "failed", lastError }).where(eq(notifications.id, id));
    out.failed++;
  };
  for (const n of await claimDue(db, "email", now, limit)) {
    const mail = renderEmail(n.templateKey, n.payload);
    if (!sender) {
      await fail(n.id, "email_not_configured");
      continue;
    }
    if (!mail || !n.recipient) {
      await fail(n.id, "no_template_or_recipient");
      continue;
    }
    if (now.getTime() - n.createdAt.getTime() > MAX_AGE_HOURS * 3_600_000) {
      await fail(n.id, "expired_before_sending");
      continue;
    }
    try {
      const r = await sender.send({ to: n.recipient, ...mail, messageRef: n.id });
      await db
        .update(notifications)
        .set({ status: "sent", sentAt: now, providerMessageId: r.providerMessageId ?? null, lastError: null })
        .where(eq(notifications.id, n.id));
      out.sent++;
    } catch (err) {
      const retryable = err instanceof EmailDeliveryError ? err.retryable : true;
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      if (!retryable || n.attempts >= MAX_EMAIL_ATTEMPTS) await fail(n.id, message);
      else {
        await db.update(notifications).set({ lastError: message }).where(eq(notifications.id, n.id));
        out.retried++;
      }
    }
  }
  return out;
}
