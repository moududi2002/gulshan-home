/**
 * Where to send the customer after sign-in. Only same-site paths are allowed, so a crafted
 * `?next=` link cannot bounce a fresh session to another website.
 */
export function safeNext(v: string | string[] | undefined | null, fallback = "/account"): string {
  const s = Array.isArray(v) ? v[0] : v;
  if (!s || !s.startsWith("/") || s.startsWith("//") || s.includes("\\") || s.length > 200) return fallback;
  if (/[\u0000-\u001f]/.test(s)) return fallback;
  return s;
}
