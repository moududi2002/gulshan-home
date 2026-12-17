/** The fields we use from a node-postgres error. */
export type PgError = { code: string; constraint?: string; message: string };

/** Finds the Postgres driver error inside a (possibly Drizzle-wrapped) error, if any. */
export function pgErrorOf(err: unknown): PgError | null {
  let e: unknown = err;
  for (let i = 0; i < 5 && e; i++) {
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      typeof e.code === "string" &&
      /^[0-9A-Z]{5}$/.test(e.code)
    ) {
      const o = e as { code: string; constraint?: unknown; message?: unknown };
      return {
        code: o.code,
        constraint: typeof o.constraint === "string" ? o.constraint : undefined,
        message: typeof o.message === "string" ? o.message : "",
      };
    }
    e = typeof e === "object" && e !== null && "cause" in e ? e.cause : undefined;
  }
  return null;
}
