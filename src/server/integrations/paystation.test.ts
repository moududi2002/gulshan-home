import { describe, expect, it, vi } from "vitest";
import { PaystationError, paystationInitiate, paystationStatus, takaToPaisa } from "./paystation";

const config = { mode: "sandbox" as const, merchantId: "M-1", password: "pw-secret" };
const reply = (body: unknown, status = 200) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );
const input = {
  invoiceNumber: "GH-261218-0001-P1",
  amountPaisa: 37_100,
  payWithCharge: false,
  reference: "GH-261218-0001",
  customerName: "Karim",
  customerPhone: "01712345678",
  customerEmail: "orders@example.com",
  callbackUrl: "https://gulshanhome.test/api/v1/payments/paystation/return?order=x",
};

describe("PayStation client", () => {
  it("converts taka to paisa only for clean amounts", () => {
    expect(takaToPaisa("371")).toBe(37_100);
    expect(takaToPaisa(371.5)).toBe(37_150);
    expect(takaToPaisa("371.05")).toBe(37_105);
    expect(takaToPaisa("abc")).toBeNull();
    expect(takaToPaisa("-5")).toBeNull();
    expect(takaToPaisa(null)).toBeNull();
  });

  it("initiates with the documented form fields and whole taka", async () => {
    const f = reply({
      status_code: "200",
      status: "success",
      payment_url: "https://sandbox.paystation.com.bd/pay/abc",
    });
    expect(await paystationInitiate(config, input, f)).toEqual({
      paymentUrl: "https://sandbox.paystation.com.bd/pay/abc",
    });
    const [url, init] = f.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://sandbox.paystation.com.bd/initiate-payment");
    const form = new URLSearchParams(String(init.body));
    expect(Object.fromEntries(form)).toMatchObject({
      merchantId: "M-1",
      invoice_number: "GH-261218-0001-P1",
      currency: "BDT",
      payment_amount: "371",
      pay_with_charge: "0",
      cust_phone: "01712345678",
      callback_url: input.callbackUrl,
    });
  });

  it("refuses fractional taka and gateway refusals", async () => {
    await expect(paystationInitiate(config, { ...input, amountPaisa: 37_150 }, reply({}))).rejects.toThrow(
      /whole taka/,
    );
    const dup = paystationInitiate(
      config,
      input,
      reply({ status_code: "1008", status: "failed", message: "dup" }),
    );
    await expect(dup).rejects.toMatchObject({ statusCode: "1008", retryable: false });
    await dup.catch((e: Error) => expect(e.message).not.toContain("pw-secret"));
  });

  it("reads transaction status by invoice and drops the payer's phone", async () => {
    const f = reply({
      status_code: "200",
      status: "success",
      data: {
        invoice_number: "GH-261218-0001-P1",
        trx_status: "Success",
        trx_id: "TRX9",
        payment_amount: "371",
        payment_method: "bKash",
        payer_mobile_no: "01700000000",
      },
    });
    const s = await paystationStatus(config, "GH-261218-0001-P1", f);
    expect(s).toMatchObject({ found: true, trxStatus: "success", trxId: "TRX9", paidPaisa: 37_100 });
    expect(JSON.stringify(s.safeRaw)).not.toContain("01700000000");
    const [url, init] = f.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://sandbox.paystation.com.bd/transaction-status");
    expect((init.headers as Record<string, string>).merchantId).toBe("M-1");
    expect(new URLSearchParams(String(init.body)).get("invoice_number")).toBe("GH-261218-0001-P1");
  });

  it("treats unknown invoices as not found and bad merchant ids as errors", async () => {
    const nf = await paystationStatus(
      config,
      "X",
      reply({ status_code: "1006", message: "Transaction not found" }),
    );
    expect(nf.found).toBe(false);
    await expect(paystationStatus(config, "X", reply({ status_code: "2001" }))).rejects.toBeInstanceOf(
      PaystationError,
    );
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(paystationStatus(config, "X", down)).rejects.toMatchObject({ retryable: true });
  });
});
