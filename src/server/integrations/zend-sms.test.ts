import { describe, expect, it, vi } from "vitest";
import { toZendRecipient, ZendSmsError, zendSendSms } from "./zend-sms";

const config = { apiKey: "sk_test_secret", senderId: "GulshanHome", baseUrl: "https://api.zendsms.com" };

const reply = (status: number, body: unknown) =>
  vi.fn(
    async () =>
      new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
  );

describe("ZendSMS client", () => {
  it("formats Bangladeshi numbers without the plus sign", () => {
    expect(toZendRecipient("+8801712345678")).toBe("8801712345678");
    expect(() => toZendRecipient("+447700900123")).toThrow(ZendSmsError);
  });

  it("sends with a bearer key and the documented fields", async () => {
    const f = reply(202, { success: true, data: { message_id: "m-1", status: "QUEUED" } });
    const r = await zendSendSms(config, { to: "+8801712345678", text: "Hello", clientRef: "n-1" }, f);
    expect(r).toEqual({ messageId: "m-1", status: "QUEUED" });
    const [url, init] = f.mock.calls[0] as unknown as [URL, RequestInit];
    expect(String(url)).toBe("https://api.zendsms.com/api/v1/send-sms");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk_test_secret");
    expect(JSON.parse(String(init.body))).toEqual({
      recipient: "8801712345678",
      sender_id: "GulshanHome",
      message: "Hello",
      client_ref: "n-1",
    });
  });

  it("maps errors to retryable or not, without leaking the key", async () => {
    const low = zendSendSms(config, { to: "+8801712345678", text: "x" }, reply(402, { code: 2201 }));
    await expect(low).rejects.toMatchObject({ httpStatus: 402, apiCode: "2201", retryable: true });
    const bad = zendSendSms(config, { to: "+8801712345678", text: "x" }, reply(401, { code: 2001 }));
    await expect(bad).rejects.toMatchObject({ httpStatus: 401, retryable: false });
    await bad.catch((e: Error) => expect(e.message).not.toContain("sk_test_secret"));
    const limited = zendSendSms(config, { to: "+8801712345678", text: "x" }, reply(429, { code: 2202 }));
    await expect(limited).rejects.toMatchObject({ retryable: true });
    const down = vi.fn(async () => {
      throw new TypeError("fetch failed");
    });
    await expect(zendSendSms(config, { to: "+8801712345678", text: "x" }, down)).rejects.toMatchObject({
      httpStatus: 0,
      retryable: true,
    });
  });
});
