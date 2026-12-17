import { serverEnv } from "../env";
import { AppError } from "../http/errors";

export interface SmsSender {
  send(to: string, text: string): Promise<{ providerMessageId?: string }>;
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

/**
 * Returns the configured SMS gateway. No gateway is wired yet (provider not chosen),
 * so outside development this fails loudly instead of pretending a code was sent.
 */
export function getSmsSender(): SmsSender {
  const env = serverEnv();
  if (env.SMS_PROVIDER === "console" && env.NODE_ENV === "development" && env.DEV_OTP_LOG === "true") {
    return new ConsoleSmsSender();
  }
  return {
    async send() {
      throw new AppError("service_unavailable", "SMS is not available right now. Please try again later.");
    },
  };
}
