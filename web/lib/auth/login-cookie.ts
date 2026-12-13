// Auth.js's login cookie: "authjs.session-token", with "__Secure-" in front on
// HTTPS, and ".0", ".1" at the end when it is split into pieces.
//
// Used in two places that only ask "is a login cookie THERE?", never "is it valid?":
//  - proxy.ts: no login cookie at all -> a real redirect to /login, before any page is made;
//  - page-guard.ts: a login cookie that no longer works -> "/logged-out" instead of "/login".
// Whether the login really works is decided by requirePageUser() / requireUser(),
// which read the cookie with Auth.js and check the user in the database.
export const LOGIN_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

export function hasLoginCookie(cookieNames: string[]): boolean {
  return cookieNames.some((name) => LOGIN_COOKIE.test(name));
}
