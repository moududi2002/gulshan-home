import { and, eq, isNull, sql } from "drizzle-orm";
import type { Database, DbOrTx } from "../db/client";
import { sessions, users } from "../db/schema";
import { randomToken, sha256 } from "./crypto";
import { SESSION_POLICY, SESSION_TOUCH_INTERVAL_SECONDS, type Surface } from "./policy";

export type SessionUser = {
  sessionId: string;
  userId: string;
  surface: Surface;
  phone: string;
  name: string | null;
  mfaVerified: boolean;
};

/**
 * Creates a server-side session and returns the raw token for the cookie.
 * Only sha256(token) is stored.
 */
export async function createSession(
  db: DbOrTx,
  input: { userId: string; surface: Surface; ip: string | null; userAgent: string | null },
  now = new Date(),
) {
  const token = randomToken();
  const policy = SESSION_POLICY[input.surface];
  const absoluteExpiresAt = new Date(now.getTime() + policy.absoluteSeconds * 1000);
  const [row] = await db
    .insert(sessions)
    .values({
      tokenHash: sha256(token),
      userId: input.userId,
      surface: input.surface,
      ip: input.ip,
      userAgent: input.userAgent,
      createdAt: now,
      lastSeenAt: now,
      idleExpiresAt: new Date(now.getTime() + policy.idleSeconds * 1000),
      absoluteExpiresAt,
    })
    .returning({ id: sessions.id });
  return { token, sessionId: row.id, expiresAt: absoluteExpiresAt };
}

/**
 * Resolves a cookie token to an active session on the given surface, or null.
 * Rejects revoked, idle-expired, absolutely-expired, wrong-surface and disabled-user sessions.
 * Slides the idle window (at most every 5 minutes).
 */
export async function getSession(
  db: Database,
  token: string | null | undefined,
  surface: Surface,
  now = new Date(),
): Promise<SessionUser | null> {
  if (!token || token.length < 32 || token.length > 128) return null;
  const [row] = await db
    .select({
      id: sessions.id,
      userId: sessions.userId,
      surface: sessions.surface,
      lastSeenAt: sessions.lastSeenAt,
      idleExpiresAt: sessions.idleExpiresAt,
      absoluteExpiresAt: sessions.absoluteExpiresAt,
      mfaVerifiedAt: sessions.mfaVerifiedAt,
      phone: users.phone,
      name: users.name,
      userStatus: users.status,
    })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt)))
    .limit(1);

  if (!row) return null;
  if (row.surface !== surface) return null;
  if (row.userStatus !== "active") return null;
  if (row.idleExpiresAt <= now || row.absoluteExpiresAt <= now) return null;

  if ((now.getTime() - row.lastSeenAt.getTime()) / 1000 >= SESSION_TOUCH_INTERVAL_SECONDS) {
    const idle = new Date(now.getTime() + SESSION_POLICY[surface].idleSeconds * 1000);
    await db
      .update(sessions)
      .set({ lastSeenAt: now, idleExpiresAt: idle < row.absoluteExpiresAt ? idle : row.absoluteExpiresAt })
      .where(eq(sessions.id, row.id));
  }

  return {
    sessionId: row.id,
    userId: row.userId,
    surface: row.surface,
    phone: row.phone,
    name: row.name,
    mfaVerified: row.mfaVerifiedAt !== null,
  };
}

/** Revokes one session by its cookie token (logout). Returns the revoked session's user, if any. */
export async function revokeSessionByToken(db: DbOrTx, token: string, now = new Date()) {
  const [row] = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.tokenHash, sha256(token)), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id, userId: sessions.userId });
  return row ?? null;
}

/** "Log out of all devices", staff disable and phone change. */
export async function revokeAllSessions(db: DbOrTx, userId: string, now = new Date()) {
  const rows = await db
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });
  return rows.length;
}

/** Removes sessions that ended more than 30 days ago (run by the worker). */
export async function pruneSessions(db: DbOrTx, now = new Date()) {
  const cutoff = new Date(now.getTime() - 30 * 86_400_000).toISOString();
  await db.execute(sql`delete from sessions where absolute_expires_at < ${cutoff} or revoked_at < ${cutoff}`);
}
