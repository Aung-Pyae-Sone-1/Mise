import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { currentUser } from "@/lib/auth/guard";
import { can, type Action } from "@/lib/auth/permissions";
import type { ActiveUser } from "@/lib/queries/users";

// The same check as requireUser() in API routes, but for pages: a page cannot
// answer 401 or 403, so it sends the visitor somewhere instead.
//
// cache(): the layout and the page both call this during ONE page load.
// React remembers the answer for that load, so the database is asked once.
const userForThisRequest = cache(currentUser);

// Auth.js's login cookie: "authjs.session-token", with "__Secure-" in front on
// HTTPS, and ".0", ".1" at the end when it is split into pieces.
const LOGIN_COOKIE = /^(__Secure-)?authjs\.session-token(\.\d+)?$/;

export async function requirePageUser(action?: Action): Promise<ActiveUser> {
  // "Only run this when a real visitor asks." Next.js may try to build pages ahead
  // of time; the login cookie only exists in a real request, and Auth.js uses a
  // random number while reading it, which must never be baked into a shared page.
  await connection();
  const user = await userForThisRequest();
  if (!user) {
    // A login cookie that no longer works (account switched off, or the cookie is
    // no longer valid) means "you were logged out". No cookie: never logged in.
    const hadLogin = (await cookies()).getAll().some((c) => LOGIN_COOKIE.test(c.name));
    redirect(hadLogin ? "/logged-out" : "/login");
  }
  if (action && !can(user.role, action)) redirect("/"); // logged in, but not allowed here
  return user;
}
