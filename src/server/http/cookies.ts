import { SESSION_COOKIE } from "../auth/policy";

export function readCookie(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export const readSessionToken = (req: Request) => readCookie(req, SESSION_COOKIE);

/** `__Host-` prefix: Secure, Path=/, no Domain, so subdomains cannot set or read it. */
export function sessionCookie(token: string, expiresAt: Date): string {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearSessionCookie(): string {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

/** Guest cart cookie: random token, only its SHA-256 hash is stored. */
export const CART_COOKIE = "__Host-gh_cart";

export const readCartToken = (req: Request) => {
  const t = readCookie(req, CART_COOKIE);
  return t && /^[A-Za-z0-9_-]{32,128}$/.test(t) ? t : null;
};

export function cartCookie(token: string, maxAgeSeconds: number): string {
  return `${CART_COOKIE}=${token}; Path=/; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Lax`;
}

export function clearCartCookie(): string {
  return `${CART_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}
