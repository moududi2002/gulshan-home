import { isIP } from "node:net";
import { randomUUID } from "node:crypto";
import { serverEnv } from "../env";

export type RequestMeta = { ip: string | null; userAgent: string | null; requestId: string };

/**
 * Client IP comes from X-Real-IP only when TRUST_PROXY=true (Nginx sets it and strips
 * any client-supplied value). Otherwise headers are ignored because clients can forge them.
 */
export function requestMeta(req: Request): RequestMeta {
  let ip: string | null = null;
  if (serverEnv().TRUST_PROXY === "true") {
    const raw = req.headers.get("x-real-ip")?.trim() ?? "";
    ip = isIP(raw) ? raw : null;
  }
  return {
    ip,
    userAgent: req.headers.get("user-agent")?.slice(0, 400) ?? null,
    requestId: req.headers.get("x-request-id")?.slice(0, 64) || randomUUID(),
  };
}
