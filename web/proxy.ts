import { NextResponse, type NextRequest } from "next/server";
import { hasLoginCookie } from "@/lib/auth/login-cookie";

// Runs BEFORE any page is made (Next.js 16 calls this file "proxy"; it used to be
// "middleware"). Job: a visitor with no login cookie at all gets a real 307
// redirect to /login.
//
// Why: app pages stream their static part first. When requirePageUser() later
// says "redirect", the headers are already sent, so the browser would get an
// empty page that then sends itself to /login. Here nothing is sent yet.
//
// This is only a quick first check ("is a login cookie there?"): no database,
// no decrypting. requirePageUser() stays the real check on every page (account
// switched off, broken cookie -> /logged-out, wrong role -> /), and every API
// route still checks requireUser() itself.
export function proxy(request: NextRequest) {
  const names = request.cookies.getAll().map((c) => c.name);
  if (hasLoginCookie(names)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url)); // 307
}

// Where the proxy runs: every page EXCEPT
//  - /api/...      routes answer 401 as JSON themselves; a redirect would break that;
//  - /_next/...    the app's own JavaScript, CSS and images;
//  - /login, /logged-out, /about   the public pages;
//  - any path with a dot in its last part (favicon.ico and other files).
export const config = {
  matcher: ["/((?!api(?:/|$)|_next/|login$|logged-out$|about$|.*\\.[^/]*$).*)"],
};
