import { eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { customerProfiles, roles, userRoles, users } from "../db/schema";
import type { RequestMeta } from "../http/context";
import { AppError } from "../http/errors";
import { writeAudit } from "../audit/audit";
import { verifyOtp } from "./otp.service";
import { createSession, revokeSessionByToken } from "./session.service";

/**
 * Customer login: verify the OTP, find or create the customer, start a `shop` session.
 * Staff surfaces use a separate login with a second factor (next step).
 * A previous session cookie on this browser is revoked (session rotation).
 */
export async function loginCustomerWithOtp(
  db: Database,
  input: { challengeId: string; phone: string; code: string; previousToken?: string | null },
  meta: RequestMeta,
  now = new Date(),
) {
  await verifyOtp(db, { ...input, purpose: "login" }, meta, now);

  return db.transaction(async (tx) => {
    let [user] = await tx.select().from(users).where(eq(users.phone, input.phone)).for("update");
    let created = false;

    if (!user) {
      [user] = await tx
        .insert(users)
        .values({ phone: input.phone, phoneVerifiedAt: now, lastLoginAt: now })
        .returning();
      await tx.insert(customerProfiles).values({ userId: user.id });
      created = true;
    } else {
      if (user.status !== "active") {
        await writeAudit(tx, {
          action: "auth.login_blocked",
          actorUserId: user.id,
          targetType: "user",
          targetId: user.id,
          after: { status: user.status },
          ip: meta.ip,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        });
        // Same message as a wrong code: does not reveal account state.
        throw new AppError("invalid_or_expired", "The code is wrong or has expired.");
      }
      await tx
        .update(users)
        .set({ lastLoginAt: now, phoneVerifiedAt: user.phoneVerifiedAt ?? now })
        .where(eq(users.id, user.id));
      await tx.insert(customerProfiles).values({ userId: user.id }).onConflictDoNothing();
    }

    const [customerRole] = await tx.select({ id: roles.id }).from(roles).where(eq(roles.key, "customer"));
    if (!customerRole) throw new Error("Role 'customer' missing: run pnpm db:seed");
    await tx.insert(userRoles).values({ userId: user.id, roleId: customerRole.id }).onConflictDoNothing();

    if (input.previousToken) await revokeSessionByToken(tx, input.previousToken, now);
    const session = await createSession(
      tx,
      { userId: user.id, surface: "shop", ip: meta.ip, userAgent: meta.userAgent },
      now,
    );

    await writeAudit(tx, {
      action: "auth.login_success",
      actorUserId: user.id,
      actorRole: "customer",
      targetType: "session",
      targetId: session.sessionId,
      after: { surface: "shop", newAccount: created },
      ip: meta.ip,
      userAgent: meta.userAgent,
      requestId: meta.requestId,
    });

    return { userId: user.id, isNewAccount: created, ...session };
  });
}
