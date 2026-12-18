import nodemailer from "nodemailer";

/**
 * SMTP mailbox sender (owner's choice, 2026-12-18: the hosting provider's mailbox).
 * TLS is required on both ports; the password never leaves this module or reaches a log.
 */

export type SmtpConfig = { host: string; port: number; user: string; password: string; from: string };
export type OutgoingEmail = { to: string; subject: string; text: string; html: string; messageRef?: string };

export class EmailDeliveryError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "EmailDeliveryError";
  }
}

export interface EmailSender {
  send(mail: OutgoingEmail): Promise<{ providerMessageId?: string }>;
}

export function smtpSender(config: SmtpConfig): EmailSender {
  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.port === 465,
    requireTLS: config.port !== 465,
    auth: { user: config.user, pass: config.password },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return {
    async send(mail) {
      try {
        const info = await transport.sendMail({
          from: config.from,
          to: mail.to,
          subject: mail.subject,
          text: mail.text,
          html: mail.html,
          headers: mail.messageRef ? { "X-Gulshan-Ref": mail.messageRef } : undefined,
        });
        return { providerMessageId: info.messageId };
      } catch (err) {
        const e = err as { responseCode?: number; code?: string };
        // 5xx SMTP replies (bad address, auth refused) will not improve on retry; 4xx and network errors may.
        const permanent = typeof e.responseCode === "number" && e.responseCode >= 500;
        throw new EmailDeliveryError(
          `SMTP ${permanent ? "refused" : "failed"} (${e.responseCode ?? e.code ?? "error"})`,
          !permanent,
        );
      }
    },
  };
}
