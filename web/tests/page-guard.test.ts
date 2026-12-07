import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// requirePageUser() is the login check for pages. A page cannot answer 401 or 403,
// so it redirects instead. Next.js's redirect() works by throwing a special error
// whose "digest" holds the address; we read that address here.

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));
// The browser's cookie names, for the "had a login cookie?" question.
const jar = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock("next/headers", () => ({ cookies: async () => ({ getAll: () => jar.names.map((name) => ({ name, value: "x" })) }) }));
// connection() only works inside a real Next.js request; a test has none.
vi.mock("next/server", async (original) => ({ ...(await original()), connection: async () => {} }));

import { pool } from "../lib/db";
import { requirePageUser } from "../lib/auth/page-guard";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
  jar.names = user ? ["authjs.session-token"] : []; // a logged-in browser has the cookie
};

// Where did the page send us? null = it let us in.
async function redirectOf(fn: () => Promise<unknown>): Promise<string | null> {
  try {
    await fn();
    return null;
  } catch (err) {
    const digest = (err as { digest?: string }).digest ?? "";
    if (!digest.startsWith("NEXT_REDIRECT")) throw err;
    return digest.split(";")[2]; // "NEXT_REDIRECT;replace;/login;307;"
  }
}

beforeAll(async () => {
  w = await createWorld("pageguard");
});
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("requirePageUser", () => {
  it("sends a logged-out visitor to /login", async () => {
    as(null);
    expect(await redirectOf(() => requirePageUser())).toBe("/login");
  });

  it("says 'logged out' when a login cookie is there but no longer works", async () => {
    session.current = null; // Auth.js could not read it (for example an old or edited cookie)
    for (const name of ["authjs.session-token", "__Secure-authjs.session-token", "__Secure-authjs.session-token.0"]) {
      jar.names = [name];
      expect(await redirectOf(() => requirePageUser())).toBe("/logged-out");
    }
  });

  it("ignores other cookies when deciding", async () => {
    session.current = null;
    jar.names = ["mise_units", "authjs.csrf-token", "authjs.callback-url"];
    expect(await redirectOf(() => requirePageUser())).toBe("/login");
  });

  it("sends a cookie with a broken user id to 'logged out'", async () => {
    session.current = { user: { id: "not-a-number" } };
    jar.names = ["authjs.session-token"];
    expect(await redirectOf(() => requirePageUser())).toBe("/logged-out");
  });

  it("lets an active owner and staff in, with their role from the database", async () => {
    as(w.ownerA);
    expect(await requirePageUser()).toMatchObject({ id: w.ownerA.id, businessId: w.ownerA.businessId, role: "owner" });
    as(w.staffA);
    expect(await requirePageUser("viewDashboard")).toMatchObject({ id: w.staffA.id, role: "staff" });
  });

  it("sends staff home from an owner-only page, and lets the owner in", async () => {
    as(w.staffA);
    expect(await redirectOf(() => requirePageUser("editSettings"))).toBe("/");
    as(w.ownerA);
    expect(await redirectOf(() => requirePageUser("editSettings"))).toBeNull();
  });

  it("keeps staff out of the money reports (/reports uses viewReports)", async () => {
    as(w.staffA);
    expect(await redirectOf(() => requirePageUser("viewReports"))).toBe("/");
    as(w.ownerA);
    expect(await redirectOf(() => requirePageUser("viewReports"))).toBeNull();
  });

  it("sends a disabled user to 'logged out' at once, even with a valid cookie", async () => {
    as(w.staffA);
    await pool.query("UPDATE users SET active = false WHERE id = $1", [w.staffA.id]);
    expect(await redirectOf(() => requirePageUser())).toBe("/logged-out");
    await pool.query("UPDATE users SET active = true WHERE id = $1", [w.staffA.id]);
  });
});
