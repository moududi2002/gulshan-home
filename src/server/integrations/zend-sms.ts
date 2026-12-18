/**
 * ZendSMS REST client (owner's choice, 2026-12-18). Server-only: the API key is a secret.
 *
 * API (developer.zendsms.com, "Send SMS"):
 *   POST {base}/api/v1/send-sms
 *   Authorization: Bearer <api key>
 *   { recipient: "8801XXXXXXXXX", sender_id, message, client_ref? }  → 202 { data: { message_id, status } }
 * Errors carry a numeric code (2001 bad key, 2201 low balance, 2202–2204 rate limits …).
 */

export type ZendSmsConfig = { apiKey: string; senderId: string; baseUrl: string; timeoutMs?: number };

export class ZendSmsError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when the request never got an answer. */
    readonly httpStatus: number,
    /** ZendSMS error code from the body, when there is one. */
    readonly apiCode: string | null,
    /** True when trying again later may work (network, timeouts, rate limits, 5xx). */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "ZendSmsError";
  }
}

/** ZendSMS wants the international number without "+": +8801712345678 → 8801712345678. */
export function toZendRecipient(e164: string): string {
  const digits = e164.replace(/^\+/, "");
  if (!/^8801[3-9]\d{8}$/.test(digits))
    throw new ZendSmsError("Not a Bangladeshi mobile number", 0, null, false);
  return digits;
}

type Fetch = typeof fetch;

function pick(obj: unknown, ...path: string[]): unknown {
  let cur = obj;
  for (const k of path) {
    if (!cur || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[k];
  }
  return cur;
}

export async function zendSendSms(
  config: ZendSmsConfig,
  input: { to: string; text: string; clientRef?: string },
  fetchImpl: Fetch = fetch,
): Promise<{ messageId: string | null; status: string | null }> {
  const body = JSON.stringify({
    recipient: toZendRecipient(input.to),
    sender_id: config.senderId,
    message: input.text,
    ...(input.clientRef ? { client_ref: input.clientRef } : {}),
  });
  let res: Response;
  try {
    res = await fetchImpl(new URL("/api/v1/send-sms", config.baseUrl), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
      signal: AbortSignal.timeout(config.timeoutMs ?? 15_000),
    });
  } catch (err) {
    const reason = err instanceof Error && err.name === "TimeoutError" ? "timed out" : "could not connect";
    throw new ZendSmsError(`ZendSMS ${reason}`, 0, null, true);
  }

  const json: unknown = await res.json().catch(() => null);
  const apiCode = pick(json, "code") ?? pick(json, "error", "code") ?? pick(json, "error_code");
  if (!res.ok || pick(json, "success") === false) {
    // Never echo the request (it holds the number and text) or the key.
    const retryable = res.status === 429 || res.status >= 500 || res.status === 402;
    throw new ZendSmsError(
      `ZendSMS rejected the message (HTTP ${res.status}${apiCode ? `, code ${String(apiCode)}` : ""})`,
      res.status,
      apiCode == null ? null : String(apiCode),
      retryable,
    );
  }
  const messageId = pick(json, "data", "message_id") ?? pick(json, "message_id");
  const status = pick(json, "data", "status") ?? pick(json, "status");
  return {
    messageId: typeof messageId === "string" ? messageId : null,
    status: typeof status === "string" ? status : null,
  };
}
