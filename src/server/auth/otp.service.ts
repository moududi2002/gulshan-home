import { and, eq, gt, isNull, sql } from "drizzle-orm";
import type { Database } from "../db/client";
import { otpChallenges, type otpPurpose } from "../db/schema";
import { serverEnv } from "../env";
import type { RequestMeta } from "../http/context";
import { AppError } from "../http/errors";
import { consumeRateLimit } from "../http/rate-limit";
import { writeAudit } from "../audit/audit";
import { uuidv7 } from "../lib/uuid";
import { generateNumericCode, hmacSha256, safeEqualHex } from "./crypto";
import { OTP_POLICY } from "./policy";
import type { SmsSender } from "./sms";

export type OtpPurpose = (typeof otpPurpose.enumValues)[number];

const codeHash = (challengeId: string, code: string) =>
  hmacSha256(`${challengeId}:${code}`, serverEnv().OTP_PEPPER);

const tooMany = (retryAfter: number) =>
  new AppError("rate_limited", "Too many code requests. Please try again later.", retryAfter);

/**
 * Creates a login code and sends it by SMS. The response is the same whether or not the
 * number has an account. Limits: 1 per minute, 5 per hour, 10 per day per phone; 20 per hour per IP.
 */
export async function requestOtp(
  db: Database,
  sms: SmsSender,
  input: { phone: string; purpose: OtpPurpose },
  meta: RequestMeta,
  now = new Date(),
) {
  if (meta.ip) {
    await consumeRateLimit(db, {
      key: `otp:send:ip:${meta.ip}`,
      limit: OTP_POLICY.maxSendsPerIpPerHour,
      windowSeconds: 3600,
    });
  }

  const code = generateNumericCode(OTP_POLICY.digits);
  const challenge = await db.transaction(async (tx) => {
    // Serialise requests for the same phone so concurrent calls cannot skip the cooldown.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${"otp:" + input.phone}))`);

    const stats = await tx.execute<{ last_at: Date | null; last_hour: number; last_day: number }>(sql`
      select max(created_at) as last_at,
             count(*) filter (where created_at > ${new Date(now.getTime() - 3600_000).toISOString()})::int as last_hour,
             count(*)::int as last_day
        from otp_challenges
       where phone = ${input.phone}
         and created_at > ${new Date(now.getTime() - 86_400_000).toISOString()}
    `);
    const { last_at, last_hour, last_day } = stats.rows[0];
    if (last_at) {
      const since = (now.getTime() - new Date(last_at).getTime()) / 1000;
      if (since < OTP_POLICY.resendCooldownSeconds) {
        throw tooMany(Math.ceil(OTP_POLICY.resendCooldownSeconds - since));
      }
    }
    if (Number(last_hour) >= OTP_POLICY.maxPerPhonePerHour) throw tooMany(3600);
    if (Number(last_day) >= OTP_POLICY.maxPerPhonePerDay) throw tooMany(86_400);

    await tx
      .update(otpChallenges)
      .set({ invalidatedAt: now })
      .where(
        and(
          eq(otpChallenges.phone, input.phone),
          eq(otpChallenges.purpose, input.purpose),
          isNull(otpChallenges.consumedAt),
          isNull(otpChallenges.invalidatedAt),
        ),
      );

    // The hash binds the code to this challenge id.
    const id = uuidv7(now.getTime());
    const [row] = await tx
      .insert(otpChallenges)
      .values({
        id,
        phone: input.phone,
        purpose: input.purpose,
        codeHash: codeHash(id, code),
        maxAttempts: OTP_POLICY.maxAttempts,
        expiresAt: new Date(now.getTime() + OTP_POLICY.ttlSeconds * 1000),
        ip: meta.ip,
        userAgent: meta.userAgent,
        createdAt: now,
      })
      .returning({ id: otpChallenges.id });
    return row;
  });

  try {
    await sms.send(input.phone, `Your Gulshan Home code is ${code}. Valid 5 minutes. Do not share it.`);
  } catch (err) {
    await db
      .update(otpChallenges)
      .set({ invalidatedAt: new Date() })
      .where(eq(otpChallenges.id, challenge.id));
    throw err instanceof AppError
      ? err
      : new AppError("service_unavailable", "Could not send the code. Please try again.");
  }

  return {
    challengeId: challenge.id,
    expiresInSeconds: OTP_POLICY.ttlSeconds,
    resendAfterSeconds: OTP_POLICY.resendCooldownSeconds,
  };
}

/**
 * Checks a code. The attempt counter is incremented atomically before comparing, so
 * parallel guesses cannot exceed 5. A correct code can be used exactly once.
 * Every failure returns the same `invalid_or_expired` error.
 */
export async function verifyOtp(
  db: Database,
  input: { challengeId: string; phone: string; code: string; purpose: OtpPurpose },
  meta: RequestMeta,
  now = new Date(),
): Promise<void> {
  if (meta.ip) {
    await consumeRateLimit(db, {
      key: `otp:verify:ip:${meta.ip}`,
      limit: OTP_POLICY.maxVerifiesPerIpPer15Min,
      windowSeconds: 900,
    });
  }
  const invalid = new AppError("invalid_or_expired", "The code is wrong or has expired.");

  const [row] = await db
    .update(otpChallenges)
    .set({ attempts: sql`${otpChallenges.attempts} + 1` })
    .where(
      and(
        eq(otpChallenges.id, input.challengeId),
        eq(otpChallenges.phone, input.phone),
        eq(otpChallenges.purpose, input.purpose),
        isNull(otpChallenges.consumedAt),
        isNull(otpChallenges.invalidatedAt),
        gt(otpChallenges.expiresAt, now),
        sql`${otpChallenges.attempts} < ${otpChallenges.maxAttempts}`,
      ),
    )
    .returning({ codeHash: otpChallenges.codeHash });

  if (!row || !safeEqualHex(row.codeHash, codeHash(input.challengeId, input.code))) {
    await writeAudit(db, {
      action: "auth.otp_failed",
      actorRole: "anonymous",
      targetType: "otp_challenge",
      targetId: input.challengeId,
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });
    throw invalid;
  }

  const consumed = await db
    .update(otpChallenges)
    .set({ consumedAt: now })
    .where(and(eq(otpChallenges.id, input.challengeId), isNull(otpChallenges.consumedAt)))
    .returning({ id: otpChallenges.id });
  if (consumed.length === 0) throw invalid;
}
