/**
 * PayStation (Bangladesh) payment gateway client (owner's choice, 2026-12-18). Server-only.
 *
 * API (paystation.com.bd/documentation):
 *   POST {base}/initiate-payment   form fields: merchantId, password, invoice_number,
 *        currency, payment_amount (integer taka), pay_with_charge (0|1), reference,
 *        cust_name, cust_phone, cust_email, callback_url
 *        → { status_code: "200", status: "success", payment_url, invoice_number, ... }
 *   POST {base}/transaction-status   header merchantId, form invoice_number
 *        → { status_code: "200", data: { invoice_number, trx_status, trx_id, payment_amount,
 *             payment_method, ... } }   trx_status: processing | success | failed | refund
 * The browser redirect and the IPN are NOT signed, so neither is trusted: every result is
 * confirmed with transaction-status, server to server, before an order moves.
 */

export const PAYSTATION_BASE_URL = {
  sandbox: "https://sandbox.paystation.com.bd",
  live: "https://api.paystation.com.bd",
} as const;

export type PaystationConfig = {
  mode: keyof typeof PAYSTATION_BASE_URL;
  merchantId: string;
  password: string;
  timeoutMs?: number;
};

export class PaystationError extends Error {
  constructor(
    message: string,
    /** PayStation status_code (e.g. "1008" duplicate invoice), or null without an answer. */
    readonly statusCode: string | null,
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = "PaystationError";
  }
}

export type PaystationStatus = {
  /** The gateway knows this invoice. */
  found: boolean;
  /** Lower-cased trx_status: processing, success, failed, refund (or another value it adds). */
  trxStatus: string | null;
  trxId: string | null;
  invoiceNumber: string | null;
  /** Amount paid, in paisa (PayStation reports taka). */
  paidPaisa: number | null;
  paymentMethod: string | null;
  /** The answer without the payer's phone number. */
  safeRaw: Record<string, unknown>;
};

type Fetch = typeof fetch;

async function post(
  config: PaystationConfig,
  path: string,
  form: Record<string, string>,
  headers: Record<string, string>,
  fetchImpl: Fetch,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(new URL(path, PAYSTATION_BASE_URL[config.mode]), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
        ...headers,
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(config.timeoutMs ?? 20_000),
    });
  } catch (err) {
    const reason = err instanceof Error && err.name === "TimeoutError" ? "timed out" : "could not connect";
    throw new PaystationError(`PayStation ${reason}`, null, true);
  }
  const body: unknown = await res.json().catch(() => null);
  if (!body || typeof body !== "object") {
    throw new PaystationError(`PayStation answered HTTP ${res.status} without JSON`, null, res.status >= 500);
  }
  return body as Record<string, unknown>;
}

const str = (v: unknown) => (v === null || v === undefined || v === "" ? null : String(v));

/** Taka (number or numeric string, at most 2 decimals) → paisa; null when not a clean amount. */
export function takaToPaisa(v: unknown): number | null {
  const s = str(v);
  if (!s || !/^\d+(\.\d{1,2})?$/.test(s.trim())) return null;
  const [whole, frac = ""] = s.trim().split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export async function paystationInitiate(
  config: PaystationConfig,
  input: {
    invoiceNumber: string;
    amountPaisa: number;
    payWithCharge: boolean;
    reference: string;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    callbackUrl: string;
  },
  fetchImpl: Fetch = fetch,
): Promise<{ paymentUrl: string }> {
  if (!Number.isSafeInteger(input.amountPaisa) || input.amountPaisa <= 0 || input.amountPaisa % 100 !== 0) {
    throw new PaystationError("PayStation takes whole taka amounts only", null, false);
  }
  const body = await post(
    config,
    "/initiate-payment",
    {
      merchantId: config.merchantId,
      password: config.password,
      invoice_number: input.invoiceNumber,
      currency: "BDT",
      payment_amount: String(input.amountPaisa / 100),
      pay_with_charge: input.payWithCharge ? "1" : "0",
      reference: input.reference,
      cust_name: input.customerName,
      cust_phone: input.customerPhone,
      cust_email: input.customerEmail,
      callback_url: input.callbackUrl,
    },
    {},
    fetchImpl,
  );
  const code = str(body.status_code);
  const url = str(body.payment_url);
  if (code === "200" && str(body.status)?.toLowerCase() === "success" && url?.startsWith("https://")) {
    return { paymentUrl: url };
  }
  // The message may echo our input; keep only the code.
  throw new PaystationError(`PayStation refused the payment (status_code ${code ?? "none"})`, code, false);
}

export async function paystationStatus(
  config: PaystationConfig,
  invoiceNumber: string,
  fetchImpl: Fetch = fetch,
): Promise<PaystationStatus> {
  const body = await post(
    config,
    "/transaction-status",
    { invoice_number: invoiceNumber },
    { merchantId: config.merchantId },
    fetchImpl,
  );
  const code = str(body.status_code);
  const data = (body.data && typeof body.data === "object" ? body.data : {}) as Record<string, unknown>;
  const { payer_mobile_no: _payer, ...safeData } = data;
  void _payer;
  const safeRaw = { status_code: code, status: str(body.status), data: safeData };
  if (code !== "200") {
    // Not found / not paid yet. 2001 and friends are configuration problems: surface them.
    if (code === "2001") throw new PaystationError("PayStation rejected our merchant id", code, false);
    return {
      found: false,
      trxStatus: null,
      trxId: null,
      invoiceNumber,
      paidPaisa: null,
      paymentMethod: null,
      safeRaw,
    };
  }
  return {
    found: true,
    trxStatus: str(data.trx_status)?.toLowerCase() ?? null,
    trxId: str(data.trx_id),
    invoiceNumber: str(data.invoice_number),
    paidPaisa: takaToPaisa(data.payment_amount),
    paymentMethod: str(data.payment_method),
    safeRaw,
  };
}
