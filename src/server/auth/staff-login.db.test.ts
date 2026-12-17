import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as adminFinance } from "@/app/api/v1/admin/finance-config/route";
import { closeDb } from "../db/client";
import { roles, userRoles, users } from "../db/schema";
import { seedReferenceData } from "../db/seed/seed";
import { openTestDb } from "../db/test/helpers";
import type { RequestMeta } from "../http/context";
import { isAppError } from "../http/errors";
import { requestOtp } from "./otp.service";
import { SESSION_COOKIE } from "./policy";
import { getSession } from "./session.service";
import type { SmsSender } from "./sms";
import {
  beginTotpEnrollment,
  staffLoginWithOtp,
  verifyStaffTotp,
  type StaffSurface,
} from "./staff-login.service";
import { stepAt, totpAt } from "./totp";

const { db, pool } = openTestDb();
let n = 0;
const meta = (): RequestMeta => ({
  ip: `10.77.${n % 250}.${++n % 250}`,
  userAgent: "vitest",
  requestId: "t",
});
const sms = new (class implements SmsSender {
  last = "";
  async send(_to: string, text: string) {
    this.last = text.match(/\d{6}/)![0];
    return {};
  }
})();

async function code(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return isAppError(e) ? e.code : String(e);
  }
  return "no-error";
}

async function makeStaff(roleKey: string | null) {
  const phone = `+8801711${String(++n).padStart(6, "0")}`;
  const [u] = await db.insert(users).values({ phone }).returning();
  if (roleKey) {
    const [r] = await db.select().from(roles).where(eq(roles.key, roleKey));
    await db.insert(userRoles).values({ userId: u.id, roleId: r.id });
  }
  return u;
}

let clock = Date.now();
async function otpLogin(phone: string, surface: StaffSurface) {
  clock += 120_000;
  const at = new Date(clock);
  const { challengeId } = await requestOtp(db, sms, { phone, purpose: "staff_login" }, meta(), at);
  return staffLoginWithOtp(db, { phone, challengeId, code: sms.last, surface }, meta(), at);
}

beforeAll(async () => {
  await seedReferenceData(db);
});
afterAll(async () => {
  await pool.end();
  await closeDb();
});

describe("staff sign-in", () => {
  it("never creates accounts and rejects people without a role on that surface", async () => {
    const customer = await makeStaff("customer");
    expect(await code(otpLogin(customer.phone, "ops"))).toBe("invalid_or_expired");
    expect(await code(otpLogin("+8801719999999", "admin"))).toBe("invalid_or_expired");
    expect(await db.$count(users, eq(users.phone, "+8801719999999"))).toBe(0);
    const agent = await makeStaff("ops_agent");
    expect(await code(otpLogin(agent.phone, "admin"))).toBe("invalid_or_expired");
  });

  it("signs ops agents straight in, without two-factor", async () => {
    const agent = await makeStaff("ops_agent");
    const r = await otpLogin(agent.phone, "ops");
    expect(r.mfa).toBe("not_required");
  });

  it("walks a new Super Admin through enrollment, then requires TOTP on every login", async () => {
    const boss = await makeStaff("super_admin");
    const first = await otpLogin(boss.phone, "admin");
    expect(first.mfa).toBe("enroll");

    // Half-signed-in session cannot use admin APIs.
    const half = await adminFinance(
      new Request("https://gulshanhome.test/x", { headers: { cookie: `${SESSION_COOKIE}=${first.token}` } }),
    );
    expect(half.status).toBe(401);

    const { secret } = await beginTotpEnrollment(db, first.token, "admin");
    const [stored] = await db.select().from(users).where(eq(users.id, boss.id));
    expect(stored.totpSecretEnc).not.toContain(secret);

    const at = new Date(clock);
    expect(await code(verifyStaffTotp(db, first.token, "admin", "000000", meta(), at))).toBe(
      "invalid_or_expired",
    );
    const verified = await verifyStaffTotp(db, first.token, "admin", totpAt(secret, stepAt(at)), meta(), at);
    expect(await getSession(db, first.token, "admin", at)).toBeNull(); // rotated
    const s = await getSession(db, verified.token, "admin", at);
    expect(s?.mfaVerified).toBe(true);

    const ok = await adminFinance(
      new Request("https://gulshanhome.test/x", {
        headers: { cookie: `${SESSION_COOKIE}=${verified.token}` },
      }),
    );
    expect(ok.status).toBe(200);

    // Next login: TOTP required, enrollment cannot be restarted, the same code cannot be replayed.
    const second = await otpLogin(boss.phone, "admin");
    expect(second.mfa).toBe("required");
    expect(await code(beginTotpEnrollment(db, second.token, "admin"))).toBe("conflict");
    expect(
      await code(verifyStaffTotp(db, second.token, "admin", totpAt(secret, stepAt(at)), meta(), at)),
    ).toBe("invalid_or_expired");
    const later = new Date(clock + 60_000);
    const again = await verifyStaffTotp(
      db,
      second.token,
      "admin",
      totpAt(secret, stepAt(later)),
      meta(),
      later,
    );
    expect((await getSession(db, again.token, "admin", later))?.mfaVerified).toBe(true);
  });

  it("requires two-factor for ops managers on the ops surface", async () => {
    const mgr = await makeStaff("ops_manager");
    expect((await otpLogin(mgr.phone, "ops")).mfa).toBe("enroll");
  });

  it("limits TOTP guesses per session", async () => {
    const boss = await makeStaff("super_admin");
    const r = await otpLogin(boss.phone, "admin");
    await beginTotpEnrollment(db, r.token, "admin");
    const at = new Date(clock);
    for (let i = 0; i < 5; i++) {
      expect(await code(verifyStaffTotp(db, r.token, "admin", "000001", meta(), at))).toBe(
        "invalid_or_expired",
      );
    }
    expect(await code(verifyStaffTotp(db, r.token, "admin", "000001", meta(), at))).toBe("rate_limited");
  });
});
