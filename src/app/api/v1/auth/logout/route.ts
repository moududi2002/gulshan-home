import { writeAudit } from "@/server/audit/audit";
import { revokeAllSessions, revokeSessionByToken } from "@/server/auth/session.service";
import { getDb } from "@/server/db/client";
import { clearSessionCookie, readSessionToken } from "@/server/http/cookies";
import { assertSameOrigin, handle, json } from "@/server/http/handler";

/** POST /api/v1/auth/logout  (?all=1 logs out of every device) */
export const POST = handle(async (req, meta) => {
  assertSameOrigin(req);
  const token = readSessionToken(req);
  const all = new URL(req.url).searchParams.get("all") === "1";
  const db = getDb();
  if (token) {
    await db.transaction(async (tx) => {
      const revoked = await revokeSessionByToken(tx, token);
      if (!revoked) return;
      const others = all ? await revokeAllSessions(tx, revoked.userId) : 0;
      await writeAudit(tx, {
        action: all ? "auth.logout_all" : "auth.logout",
        actorUserId: revoked.userId,
        targetType: "session",
        targetId: revoked.id,
        after: { otherSessionsRevoked: others },
        ip: meta.ip,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      });
    });
  }
  return json({ ok: true }, { headers: { "set-cookie": clearSessionCookie() } });
});
