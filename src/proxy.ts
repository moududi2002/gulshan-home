import { type NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE } from "@/server/auth/policy";

/**
 * Staff panels: a visitor with no session cookie at all goes straight to that panel's sign-in
 * page, before any page renders. This is only a fast path; every panel still checks the
 * session, surface and role on the server (an expired or wrong session also lands on sign-in).
 */
export function proxy(req: NextRequest) {
  const surface = req.nextUrl.pathname.split("/")[1];
  if (req.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  return NextResponse.redirect(new URL(`/${surface}/login`, req.url), 303);
}

export const config = {
  // Panel pages only; sign-in pages and APIs are excluded.
  matcher: ["/(ops|store|rider|admin|support)", "/(ops|store|rider|admin|support)/((?!login).*)"],
};
