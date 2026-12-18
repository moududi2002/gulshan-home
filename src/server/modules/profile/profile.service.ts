import { eq } from "drizzle-orm";
import { z } from "zod";
import type { Database } from "../../db/client";
import { users } from "../../db/schema";

/** A display name: letters (any script), spaces, dots, hyphens and apostrophes. */
export const profileInput = z.strictObject({
  name: z
    .string()
    .trim()
    .max(60)
    .regex(/^[\p{L}\p{M}][\p{L}\p{M} .'-]*$/u, "Use letters, spaces, dots or hyphens.")
    .nullable(),
});

export async function updateName(db: Database, userId: string, name: string | null) {
  const [u] = await db
    .update(users)
    .set({ name: name ? name.replace(/\s+/g, " ") : null, updatedAt: new Date() })
    .where(eq(users.id, userId))
    .returning({ name: users.name });
  return u;
}
