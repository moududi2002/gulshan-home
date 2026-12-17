import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as logoutPost } from "@/app/api/v1/auth/logout/route";
import { POST as requestPost } from "@/app/api/v1/auth/otp/request/route";
import { POST as verifyPost } from "@/app/api/v1/auth/otp/verify/route";
import { GET as sessionGet } from "@/app/api/v1/auth/session/route";
import { closeDb } from "../db/client";
import { auditLogs, otpChallenges, sessions, userRoles, users } from "../db/schema";
import { seedReferenceData } from "../db/seed/seed";
import { openTestDb } from "../db/test/helpers";
import type { RequestMeta } from "../http/context";
import { isAppError } from "../http/errors";
import { loginCustomerWithOtp } from "./customer-login.service";
import { requestOtp, verifyOtp } from "./otp.service";
import { SESSION_COOKIE } from "./policy";
import { getSession, revokeAllSessions } from "./session.service";
import type { SmsSender } from "./sms";

const { db, pool } = openTestDb();

/** Captures SMS instead of sending; tests read the code from here. */
class CaptureSms implements SmsSender {
  messages: { to: string; text: string }[] = [];
  async send(to: string, text: string) {
    this.messages.push({ to, text });
    return {};
  }
  lastCode() {
    const m = this.messages.at(-1)?.text.match(/\b(\d{6})\b/);
    if (!m) throw new Error("no code sent");
    return m[1];
  }
}

let n = 0;
const nextPhone = () => `+8801811${String(++n).padStart(6, "0")}`;
const meta = (ip = `10.0.${n % 250}.${(n * 7) % 250}`): RequestMeta => ({
  ip,
  userAgent: "vitest",
  requestId: "t",
});

async function errorCode(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return isAppError(e) ? e.code : String(e);
  }
  return "no-error";
}

beforeAll(async () => {
  await seedReferenceData(db);
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("OTP request", () => {
  let sms: CaptureSms;
  beforeEach(() => {
    sms = new CaptureSms();
  });

  it("stores only a hash of the code, with a 5-minute expiry", async () => {
    const phone = nextPhone();
    const now = new Date();
    const res = await requestOtp(db, sms, { phone, purpose: "login" }, meta(), now);
    const code = sms.lastCode();
    const [row] = await db.select().from(otpChallenges).where(eq(otpChallenges.id, res.challengeId));
    expect(row.codeHash).not.toContain(code);
    expect(row.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.expiresAt.getTime() - now.getTime()).toBe(300_000);
    expect(res).toMatchObject({ expiresInSeconds: 300, resendAfterSeconds: 60 });
  });

  it("enforces a 60 s resend cooldown and invalidates the older code on resend", async () => {
    const phone = nextPhone();
    const t0 = new Date();
    const first = await requestOtp(db, sms, { phone, purpose: "login" }, meta(), t0);
    const firstCode = sms.lastCode();
    expect(
      await errorCode(
        requestOtp(db, sms, { phone, purpose: "login" }, meta(), new Date(t0.getTime() + 30_000)),
      ),
    ).toBe("rate_limited");
    const t1 = new Date(t0.getTime() + 61_000);
    await requestOtp(db, sms, { phone, purpose: "login" }, meta(), t1);
    expect(
      await errorCode(
        verifyOtp(
          db,
          { challengeId: first.challengeId, phone, code: firstCode, purpose: "login" },
          meta(),
          t1,
        ),
      ),
    ).toBe("invalid_or_expired");
  });

  it("allows at most 5 codes per phone per hour", async () => {
    const phone = nextPhone();
    const t0 = Date.now();
    for (let i = 0; i < 5; i++) {
      await requestOtp(db, sms, { phone, purpose: "login" }, meta(), new Date(t0 + i * 61_000));
    }
    expect(
      await errorCode(requestOtp(db, sms, { phone, purpose: "login" }, meta(), new Date(t0 + 5 * 61_000))),
    ).toBe("rate_limited");
  });

  it("limits sends per IP across different phones", async () => {
    const ip = "198.51.100.77";
    for (let i = 0; i < 20; i++)
      await requestOtp(db, sms, { phone: nextPhone(), purpose: "login" }, meta(ip));
    expect(await errorCode(requestOtp(db, sms, { phone: nextPhone(), purpose: "login" }, meta(ip)))).toBe(
      "rate_limited",
    );
  });

  it("does not pretend to send when SMS fails, and voids the code", async () => {
    const failing: SmsSender = {
      async send() {
        throw new Error("gateway down");
      },
    };
    const phone = nextPhone();
    expect(await errorCode(requestOtp(db, failing, { phone, purpose: "login" }, meta()))).toBe(
      "service_unavailable",
    );
    const rows = await db.select().from(otpChallenges).where(eq(otpChallenges.phone, phone));
    expect(rows).toHaveLength(1);
    expect(rows[0].invalidatedAt).not.toBeNull();
  });
});

describe("OTP verify", () => {
  const sms = new CaptureSms();

  it("accepts the right code once only", async () => {
    const phone = nextPhone();
    const { challengeId } = await requestOtp(db, sms, { phone, purpose: "login" }, meta());
    const code = sms.lastCode();
    await verifyOtp(db, { challengeId, phone, code, purpose: "login" }, meta());
    expect(await errorCode(verifyOtp(db, { challengeId, phone, code, purpose: "login" }, meta()))).toBe(
      "invalid_or_expired",
    );
  });

  it("locks the code after 5 wrong attempts, even if the 6th is right", async () => {
    const phone = nextPhone();
    const { challengeId } = await requestOtp(db, sms, { phone, purpose: "login" }, meta());
    const code = sms.lastCode();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      expect(
        await errorCode(
          verifyOtp(db, { challengeId, phone, code: wrong, purpose: "login" }, meta(`10.9.9.${i}`)),
        ),
      ).toBe("invalid_or_expired");
    }
    expect(
      await errorCode(verifyOtp(db, { challengeId, phone, code, purpose: "login" }, meta("10.9.9.9"))),
    ).toBe("invalid_or_expired");
    const failures = await db.select().from(auditLogs).where(eq(auditLogs.targetId, challengeId));
    expect(failures.length).toBe(6);
    expect(JSON.stringify(failures)).not.toContain(code);
  });

  it("rejects an expired code and a code for another phone", async () => {
    const phone = nextPhone();
    const t0 = new Date();
    const { challengeId } = await requestOtp(db, sms, { phone, purpose: "login" }, meta(), t0);
    const code = sms.lastCode();
    expect(
      await errorCode(verifyOtp(db, { challengeId, phone: nextPhone(), code, purpose: "login" }, meta(), t0)),
    ).toBe("invalid_or_expired");
    expect(
      await errorCode(
        verifyOtp(
          db,
          { challengeId, phone, code, purpose: "login" },
          meta(),
          new Date(t0.getTime() + 301_000),
        ),
      ),
    ).toBe("invalid_or_expired");
  });

  it("does not let parallel guesses exceed the attempt limit", async () => {
    const phone = nextPhone();
    const { challengeId } = await requestOtp(db, sms, { phone, purpose: "login" }, meta());
    await Promise.allSettled(
      Array.from({ length: 12 }, (_, i) =>
        verifyOtp(
          db,
          { challengeId, phone, code: String(100000 + i), purpose: "login" },
          meta(`10.8.0.${i}`),
        ),
      ),
    );
    const [row] = await db.select().from(otpChallenges).where(eq(otpChallenges.id, challengeId));
    expect(row.attempts).toBe(5);
  });
});

describe("customer login and sessions", () => {
  const sms = new CaptureSms();

  // Each login happens 2 minutes after the previous one, past the resend cooldown.
  let clock = Date.now();
  async function login(phone: string, previousToken?: string) {
    clock += 120_000;
    const at = new Date(clock);
    const { challengeId } = await requestOtp(db, sms, { phone, purpose: "login" }, meta(), at);
    return loginCustomerWithOtp(db, { challengeId, phone, code: sms.lastCode(), previousToken }, meta(), at);
  }

  it("creates a customer on first login and reuses it later", async () => {
    const phone = nextPhone();
    const first = await login(phone);
    expect(first.isNewAccount).toBe(true);
    const roles = await db.select().from(userRoles).where(eq(userRoles.userId, first.userId));
    expect(roles).toHaveLength(1);
    const second = await login(phone, first.token);
    expect(second.isNewAccount).toBe(false);
    expect(second.userId).toBe(first.userId);
    // Rotation: the old session is revoked.
    expect(await getSession(db, first.token, "shop")).toBeNull();
    expect((await getSession(db, second.token, "shop"))?.userId).toBe(first.userId);
  });

  it("stores only the session token hash", async () => {
    const s = await login(nextPhone());
    const [row] = await db.select().from(sessions).where(eq(sessions.id, s.sessionId));
    expect(row.tokenHash).not.toBe(s.token);
    expect(row.tokenHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("rejects disabled users without revealing why", async () => {
    const phone = nextPhone();
    const s = await login(phone);
    await db.update(users).set({ status: "disabled" }).where(eq(users.id, s.userId));
    expect(await getSession(db, s.token, "shop")).toBeNull();
    expect(await errorCode(login(phone))).toBe("invalid_or_expired");
  });

  it("enforces surface, idle and absolute expiry, and revoke-all", async () => {
    const s = await login(nextPhone());
    expect(await getSession(db, s.token, "admin")).toBeNull();
    expect(await getSession(db, s.token, "shop", new Date(clock + 31 * 86_400_000))).toBeNull();
    expect(await getSession(db, s.token, "shop", new Date(clock + 91 * 86_400_000))).toBeNull();
    expect(await getSession(db, s.token, "shop")).not.toBeNull();
    await revokeAllSessions(db, s.userId);
    expect(await getSession(db, s.token, "shop")).toBeNull();
    expect(await getSession(db, "x".repeat(43), "shop")).toBeNull();
  });
});

describe("auth HTTP routes", () => {
  const ORIGIN = "https://gulshanhome.test";
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN, "x-real-ip": "203.0.113.9", ...headers },
      body: JSON.stringify(body),
    });

  it("runs the full request → verify → session → logout flow with a secure cookie", async () => {
    // The route uses the real SMS sender, which is not configured in tests: it must refuse.
    const phone = "01812-000999";
    const refused = await requestPost(post("/api/v1/auth/otp/request", { phone }));
    expect(refused.status).toBe(503);

    // Create the challenge through the service (captured SMS), then verify over HTTP.
    const sms = new CaptureSms();
    const { challengeId } = await requestOtp(
      db,
      sms,
      { phone: "+8801812000999", purpose: "login" },
      meta(),
      new Date(Date.now() + 61_000),
    );
    const res = await verifyPost(
      post("/api/v1/auth/otp/verify", { phone, challengeId, code: sms.lastCode() }),
    );
    expect(res.status).toBe(200);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(new RegExp(`^${SESSION_COOKIE.replace("$", "\\$")}=`));
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(res.headers.get("cache-control")).toBe("no-store");
    const token = cookie.split(";")[0].split("=")[1];

    const me = await sessionGet(
      new Request(`${ORIGIN}/api/v1/auth/session`, { headers: { cookie: `${SESSION_COOKIE}=${token}` } }),
    );
    const body = await me.json();
    expect(body.user.phoneMasked).toBe("01XXX-XXX999");
    expect(JSON.stringify(body)).not.toContain("+8801812000999");

    const out = await logoutPost(post("/api/v1/auth/logout", {}, { cookie: `${SESSION_COOKIE}=${token}` }));
    expect(out.status).toBe(200);
    expect(out.headers.get("set-cookie")).toContain("Max-Age=0");
    const after = await sessionGet(
      new Request(`${ORIGIN}/api/v1/auth/session`, { headers: { cookie: `${SESSION_COOKIE}=${token}` } }),
    );
    expect((await after.json()).user).toBeNull();
  });

  it("blocks cross-site requests", async () => {
    const res = await requestPost(
      post("/api/v1/auth/otp/request", { phone: "01712345678" }, { origin: "https://evil.example" }),
    );
    expect(res.status).toBe(403);
    const noOrigin = new Request(`${ORIGIN}/api/v1/auth/otp/request`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ phone: "01712345678" }),
    });
    expect((await requestPost(noOrigin)).status).toBe(403);
  });

  it("validates input strictly and never leaks internals", async () => {
    const bad = await requestPost(post("/api/v1/auth/otp/request", { phone: "+447911123456" }));
    expect(bad.status).toBe(400);
    const extra = await requestPost(
      post("/api/v1/auth/otp/request", { phone: "01712345678", role: "admin" }),
    );
    expect(extra.status).toBe(400);
    const wrongCode = await verifyPost(
      post("/api/v1/auth/otp/verify", {
        phone: "01712345678",
        challengeId: "0190c7c4-0000-7000-8000-000000000000",
        code: "123456",
      }),
    );
    expect(wrongCode.status).toBe(400);
    const body = await wrongCode.json();
    expect(body.error.code).toBe("invalid_or_expired");
    expect(JSON.stringify(body)).not.toMatch(/stack|select|sql/i);
  });
});
