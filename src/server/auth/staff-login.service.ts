import { and, eq, inArray, isNull } from "drizzle-orm";
import type { Database } from "../db/client";
import { roles, sessions, userRoles, users } from "../db/schema";
import { serverEnv } from "../env";
import type { RequestMeta } from "../http/context";
import { AppError } from "../http/errors";
import { consumeRateLimit } from "../http/rate-limit";
import { writeAudit } from "../audit/audit";
import { mfaRequired } from "./authorize";
import { verifyOtp } from "./otp.service";
import { type RoleKey, SURFACE_ROLES } from "./permissions";
import { maskPhone } from "./phone";
import type { Surface } from "./policy";
import { createSession, getSession, revokeSessionByToken } from "./session.service";
import { decryptSecret, encryptSecret, generateTotpSecret, otpauthUri, verifyTotp } from "./totp";

export type StaffSurface = Exclude<Surface, "shop">;
export type MfaState = "not_required" | "required" | "enroll";

const invalid = () => new AppError("invalid_or_expired", "The code is wrong or has expired.");

function totpKey(): string {
  const key = serverEnv().TOTP_ENC_KEY;
  if (!key) throw new AppError("service_unavailable", "Two-factor sign-in is not configured.");
  return key;
}

async function surfaceRoles(db: Database, userId: string, surface: StaffSurface): Promise<RoleKey[]> {
  const allowed = SURFACE_ROLES[surface] as readonly RoleKey[];
  const rows = await db
    .select({ key: roles.key })
    .from(userRoles)
    .innerJoin(roles, eq(roles.id, userRoles.roleId))
    .where(and(eq(userRoles.userId, userId), inArray(roles.key, [...allowed])));
  return rows.map((r) => r.key as RoleKey);
}

/**
 * Step 1 of staff sign-in: phone OTP (purpose staff_login). Staff accounts are never created
 * here; unknown, disabled or wrong-surface accounts get the same error as a wrong code.
 * Returns a session that is only "half signed in" when two-factor is required.
 */
export async function staffLoginWithOtp(
  db: Database,
  input: {
    phone: string;
    challengeId: string;
    code: string;
    surface: StaffSurface;
    previousToken?: string | null;
  },
  meta: RequestMeta,
  now = new Date(),
) {
  await verifyOtp(db, { ...input, purpose: "staff_login" }, meta, now);

  const [user] = await db.select().from(users).where(eq(users.phone, input.phone));
  const roleKeys = user && user.status === "active" ? await surfaceRoles(db, user.id, input.surface) : [];
  if (!user || roleKeys.length === 0) {
    await writeAudit(db, {
      action: "auth.staff_login_denied",
      actorUserId: user?.id ?? null,
      targetType: "surface",
      targetId: input.surface,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw invalid();
  }

  const needsMfa = mfaRequired(input.surface, roleKeys);
  const mfa: MfaState = !needsMfa ? "not_required" : user.totpEnabledAt ? "required" : "enroll";

  return db.transaction(async (tx) => {
    if (input.previousToken) await revokeSessionByToken(tx, input.previousToken, now);
    const session = await createSession(
      tx,
      { userId: user.id, surface: input.surface, ip: meta.ip, userAgent: meta.userAgent },
      now,
    );
    await tx.update(users).set({ lastLoginAt: now }).where(eq(users.id, user.id));
    await writeAudit(tx, {
      action: needsMfa ? "auth.staff_otp_passed" : "auth.login_success",
      actorUserId: user.id,
      actorRole: roleKeys.join(","),
      targetType: "session",
      targetId: session.sessionId,
      after: { surface: input.surface, mfa },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return { ...session, userId: user.id, mfa };
  });
}

/** Starts authenticator enrollment for a signed-in staff member without TOTP. */
export async function beginTotpEnrollment(db: Database, token: string | null, surface: StaffSurface) {
  const session = await getSession(db, token, surface);
  if (!session) throw new AppError("unauthenticated", "Please sign in.");
  const [user] = await db.select().from(users).where(eq(users.id, session.userId));
  if (user.totpEnabledAt) throw new AppError("conflict", "An authenticator is already set up.");
  const secret = generateTotpSecret();
  await db
    .update(users)
    .set({ totpSecretEnc: encryptSecret(secret, totpKey()), totpLastStep: null })
    .where(and(eq(users.id, user.id), isNull(users.totpEnabledAt)));
  // The secret is shown once, so the staff member can add it to their authenticator app.
  return { secret, otpauthUri: otpauthUri(secret, maskPhone(user.phone)) };
}

/**
 * Step 2: checks the authenticator code (also completes enrollment), then rotates the
 * session into a fully verified one. 5 attempts per 15 minutes per session.
 */
export async function verifyStaffTotp(
  db: Database,
  token: string | null,
  surface: StaffSurface,
  code: string,
  meta: RequestMeta,
  now = new Date(),
) {
  const session = await getSession(db, token, surface, now);
  if (!session || !token) throw new AppError("unauthenticated", "Please sign in.");
  await consumeRateLimit(db, { key: `totp:session:${session.sessionId}`, limit: 5, windowSeconds: 900 }, now);

  return db.transaction(async (tx) => {
    const [user] = await tx.select().from(users).where(eq(users.id, session.userId)).for("update");
    if (!user.totpSecretEnc) throw new AppError("conflict", "Set up an authenticator first.");
    const step = verifyTotp(decryptSecret(user.totpSecretEnc, totpKey()), code, now);
    if (step === null || (user.totpLastStep !== null && step <= user.totpLastStep)) {
      await writeAudit(tx, {
        action: "auth.totp_failed",
        actorUserId: user.id,
        targetType: "session",
        targetId: session.sessionId,
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
      throw invalid();
    }
    const enrolled = !user.totpEnabledAt;
    await tx
      .update(users)
      .set({ totpLastStep: step, totpEnabledAt: user.totpEnabledAt ?? now })
      .where(eq(users.id, user.id));

    // Rotate: the half-signed-in session ends, a verified one begins.
    await revokeSessionByToken(tx, token, now);
    const fresh = await createSession(
      tx,
      { userId: user.id, surface, ip: meta.ip, userAgent: meta.userAgent },
      now,
    );
    await tx.update(sessions).set({ mfaVerifiedAt: now }).where(eq(sessions.id, fresh.sessionId));
    await writeAudit(tx, {
      action: enrolled ? "auth.totp_enrolled" : "auth.login_success",
      actorUserId: user.id,
      targetType: "session",
      targetId: fresh.sessionId,
      after: { surface, mfa: true },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    return fresh;
  });
}
