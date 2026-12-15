import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { pool } from "../lib/db";
import { DEMO_LOGINS, isDemoLogin } from "../lib/auth/demo-logins";
import { verifyLogin } from "../lib/auth/verify-login";

// Only the two demo names may log in (docs/security.md). Every other name is
// refused before the database or bcrypt are used, so a flood of made-up names
// costs almost nothing.

const MADE_UP = `nobody_${Date.now()}`;

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  await pool.query("DELETE FROM login_failures WHERE login = ANY($1)", [[MADE_UP, "demo_staff"]]);
  await pool.end();
});

describe("isDemoLogin", () => {
  it("knows exactly the two demo names", () => {
    expect([...DEMO_LOGINS]).toEqual(["demo_owner", "demo_staff"]);
    expect(isDemoLogin("demo_owner")).toBe(true);
    expect(isDemoLogin("demo_staff")).toBe(true);
  });

  it("ignores capital letters, like the database does", () => {
    expect(isDemoLogin("DEMO_Owner")).toBe(true);
    expect(isDemoLogin("Demo_Staff")).toBe(true);
  });

  it("refuses every other name, also ones that only look alike", () => {
    for (const name of ["admin", "owner", "demo", "demo_owner2", "demo-owner", "demo_ownerx", "xdemo_staff", ""]) {
      expect(isDemoLogin(name), name).toBe(false);
    }
  });
});

describe("verifyLogin with a name that is not a demo name", () => {
  it("refuses it without asking the database", async () => {
    const query = vi.spyOn(pool, "query");
    expect(await verifyLogin(MADE_UP, "owner123")).toBeNull();
    expect(query).not.toHaveBeenCalled();
  });

  it("does not count it towards the wrong-password limit", async () => {
    expect(await verifyLogin(MADE_UP, "wrong")).toBeNull();
    const { rows } = await pool.query("SELECT 1 FROM login_failures WHERE login = $1", [MADE_UP]);
    expect(rows).toHaveLength(0);
  });

  it("still checks a demo name in the database (with surrounding spaces and capitals)", async () => {
    const query = vi.spyOn(pool, "query");
    expect(await verifyLogin("  Demo_Staff ", "wrong")).toBeNull();
    expect(query).toHaveBeenCalled();
  });
});
