/**
 * Bootstraps the first Super Admin (there is no sign-up for staff).
 * Run on the server by the owner:  pnpm admin:create-super-admin +8801XXXXXXXXX "Full Name"
 * The person then signs in at the admin login with phone OTP and sets up an authenticator app.
 */
import { existsSync } from "node:fs";
import { eq } from "drizzle-orm";
import { normalizeBdPhone } from "../../src/server/auth/phone";
import { closeDb, getDb } from "../../src/server/db/client";
import { auditLogs, roles, userRoles, users } from "../../src/server/db/schema";

async function main() {
  if (!process.env.DATABASE_URL && existsSync(".env.local")) process.loadEnvFile(".env.local");
  const phone = normalizeBdPhone(process.argv[2] ?? "");
  const name = process.argv[3]?.trim() || null;
  if (!phone) throw new Error("Usage: pnpm admin:create-super-admin <BD mobile number> [name]");
  const db = getDb();
  try {
    await db.transaction(async (tx) => {
      const [role] = await tx.select().from(roles).where(eq(roles.key, "super_admin"));
      if (!role) throw new Error("Run pnpm db:seed first.");
      let [user] = await tx.select().from(users).where(eq(users.phone, phone));
      if (!user) [user] = await tx.insert(users).values({ phone, name }).returning();
      await tx.insert(userRoles).values({ userId: user.id, roleId: role.id }).onConflictDoNothing();
      await tx.insert(auditLogs).values({
        action: "role.granted",
        actorRole: "cli",
        targetType: "user",
        targetId: user.id,
        after: { role: "super_admin", via: "create-super-admin script" },
      });
    });
    console.log(`Super admin ready for ${phone.slice(0, 6)}XXXX${phone.slice(-3)}.`);
  } finally {
    await closeDb();
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
