import { serverEnv } from "../env";
import { AppError } from "../http/errors";
import { ZendSmsError, zendSendSms } from "../integrations/zend-sms";

export interface SmsSender {
  /** `clientRef` is our own reference (e.g. the notification id) for tracing and deduplication. */
  send(to: string, text: string, clientRef?: string): Promise<{ providerMessageId?: string }>;
}

/**
 * Development only: prints the message to the server console so OTP login can be tried
 * without an SMS gateway. Refuses to run unless NODE_ENV=development and DEV_OTP_LOG=true.
 */
class ConsoleSmsSender implements SmsSender {
  async send(to: string, text: string) {
    console.info(`[dev-sms] to ${to}: ${text}`);
    return {};
  }
}

/** Sends through ZendSMS. Errors keep their retry hint; the text and key are never logged. */
class ZendSmsSender implements SmsSender {
  constructor(private readonly config: { apiKey: string; senderId: string; baseUrl: string }) {}
  async send(to: string, text: string, clientRef?: string) {
    try {
      const r = await zendSendSms(this.config, { to, text, clientRef });
      return { providerMessageId: r.messageId ?? undefined };
    } catch (err) {
      if (err instanceof ZendSmsError) {
        console.error(`[sms] ${err.message}`);
        throw new SmsDeliveryError(err.message, err.retryable);
      }
      throw err;
    }
  }
}

/** A gateway refused or could not take the message. `retryable` says whether to try later. */
export class SmsDeliveryError extends AppError {
  constructor(
    readonly reason: string,
    readonly retryable: boolean,
  ) {
    super("service_unavailable", "SMS is not available right now. Please try again later.");
  }
}

/**
 * Returns the configured SMS gateway (SMS_PROVIDER). With no gateway configured this fails
 * loudly instead of pretending a message was sent.
 */
export function getSmsSender(): SmsSender {
  const env = serverEnv();
  if (env.SMS_PROVIDER === "zend") {
    return new ZendSmsSender({
      apiKey: env.ZENDSMS_API_KEY!,
      senderId: env.ZENDSMS_SENDER_ID!,
      baseUrl: env.ZENDSMS_BASE_URL,
    });
  }
  if (env.SMS_PROVIDER === "console" && env.NODE_ENV === "development" && env.DEV_OTP_LOG === "true") {
    return new ConsoleSmsSender();
  }
  return {
    async send() {
      throw new AppError("service_unavailable", "SMS is not available right now. Please try again later.");
    },
  };
}

/** The configured gateway, or null when none is set (the SMS queue then records "not configured"). */
export function getConfiguredSmsSender(): SmsSender | null {
  const env = serverEnv();
  if (env.SMS_PROVIDER === "zend") return getSmsSender();
  if (env.SMS_PROVIDER === "console" && env.NODE_ENV === "development" && env.DEV_OTP_LOG === "true") {
    return getSmsSender();
  }
  return null;
}
