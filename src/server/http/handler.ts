import { connection } from "next/server";
import { z } from "zod";
import { serverEnv } from "../env";
import { requestMeta, type RequestMeta } from "./context";
import { AppError, isAppError } from "./errors";

const MAX_JSON_BYTES = 16 * 1024;

/**
 * CSRF defence for cookie-authenticated writes (with SameSite=Lax cookies):
 * the Origin header must equal our site origin. Browsers always send Origin on POST.
 */
export function assertSameOrigin(req: Request) {
  const allowed = new URL(serverEnv().NEXT_PUBLIC_SITE_URL).origin;
  const origin = req.headers.get("origin");
  if (origin) {
    if (origin !== allowed) throw new AppError("forbidden", "Cross-site request blocked.");
    return;
  }
  if (req.headers.get("sec-fetch-site") === "same-origin") return;
  throw new AppError("forbidden", "Cross-site request blocked.");
}

/** Parses a small JSON body against a strict schema (unknown fields are rejected). */
export async function parseJson<T extends z.ZodType>(req: Request, schema: T): Promise<z.infer<T>> {
  const type = req.headers.get("content-type") ?? "";
  if (!type.toLowerCase().startsWith("application/json")) {
    throw new AppError("bad_request", "Expected application/json.");
  }
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new AppError("bad_request", "Request body too large.");
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new AppError("bad_request", "Invalid JSON.");
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "body"))];
    throw new AppError("bad_request", `Invalid input: ${fields.join(", ")}`);
  }
  return parsed.data;
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("content-type", "application/json; charset=utf-8");
  headers.set("cache-control", "no-store");
  return new Response(JSON.stringify(body), { ...init, headers });
}

/**
 * Wraps a route handler: request id, safe error responses (no stack traces or internals),
 * Retry-After on 429.
 */
export function handle(fn: (req: Request, meta: RequestMeta) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    // API responses are per-request: tell Next.js never to prerender them at build time.
    // (NEXT_RUNTIME is set only inside the Next.js server, not in unit tests.)
    if (process.env.NEXT_RUNTIME) await connection();
    const meta = requestMeta(req);
    try {
      const res = await fn(req, meta);
      res.headers.set("x-request-id", meta.requestId);
      return res;
    } catch (err) {
      if (isAppError(err)) {
        const headers: Record<string, string> = { "x-request-id": meta.requestId };
        if (err.retryAfterSeconds) headers["retry-after"] = String(err.retryAfterSeconds);
        return json(
          {
            error: {
              code: err.code,
              message: err.message,
              retryAfterSeconds: err.retryAfterSeconds,
              details: err.details,
            },
          },
          { status: err.status, headers },
        );
      }
      console.error(`[${meta.requestId}]`, err);
      return json(
        { error: { code: "internal", message: "Something went wrong. Please try again." } },
        { status: 500, headers: { "x-request-id": meta.requestId } },
      );
    }
  };
}

/** `handle` for dynamic routes (e.g. `[slug]`): passes the awaited route params. */
export function handleWithParams<P extends Record<string, string>>(
  fn: (req: Request, meta: RequestMeta, params: P) => Promise<Response>,
) {
  return (req: Request, ctx: { params: Promise<P> }): Promise<Response> =>
    handle(async (r, meta) => fn(r, meta, await ctx.params))(req);
}

/** Parses the query string against a strict schema (unknown or repeated keys are rejected). */
export function parseQuery<T extends z.ZodType>(req: Request, schema: T): z.infer<T> {
  const params = new URL(req.url).searchParams;
  const data: Record<string, string> = {};
  for (const [k, v] of params) {
    if (k in data) throw new AppError("bad_request", `Invalid input: ${k}`);
    data[k] = v;
  }
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.map((i) => i.path.join(".") || "query"))];
    throw new AppError("bad_request", `Invalid input: ${fields.join(", ")}`);
  }
  return parsed.data;
}

/** Parses a route param (e.g. an id) or answers 404, so malformed ids look like missing ones. */
export function parseParam<T extends z.ZodType>(value: string, schema: T): z.infer<T> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new AppError("not_found", "Not found.");
  return parsed.data;
}
