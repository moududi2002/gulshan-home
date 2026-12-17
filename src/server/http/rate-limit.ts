import { sql } from "drizzle-orm";
import type { DbOrTx } from "../db/client";
import { AppError } from "./errors";

export type RateLimitRule = { key: string; limit: number; windowSeconds: number };

/**
 * Fixed-window counter in PostgreSQL. Increments atomically and throws 429 with
 * Retry-After once `limit` is exceeded inside the window.
 */
export async function consumeRateLimit(db: DbOrTx, rule: RateLimitRule, now = new Date()) {
  const windowMs = rule.windowSeconds * 1000;
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const res = await db.execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count)
    values (${rule.key}, ${windowStart.toISOString()}, 1)
    on conflict (key, window_start) do update set count = rate_limits.count + 1
    returning count
  `);
  const count = Number(res.rows[0]?.count ?? 0);
  if (count > rule.limit) {
    const retryAfter = Math.max(1, Math.ceil((windowStart.getTime() + windowMs - now.getTime()) / 1000));
    throw new AppError("rate_limited", "Too many requests. Please try again later.", retryAfter);
  }
  return { count, remaining: Math.max(0, rule.limit - count) };
}
