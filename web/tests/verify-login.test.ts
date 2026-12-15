import bcrypt from "bcryptjs";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "../lib/db";
import { DUMMY_HASH, verifyLogin } from "../lib/auth/verify-login";

// The real name check (only the two demo names), plus the temporary disabled
// user below, so the "disabled user" test can use it without switching off a
// demo account that other test files use at the same time.
vi.mock("../lib/auth/demo-logins", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/auth/demo-logins")>();
  return { ...real, isDemoLogin: (login: string) => real.isDemoLogin(login) || login.startsWith("test_inactive_") };
});

// A temporary, disabled user. Created before the tests and deleted after them.
const TEMP = `test_inactive_${Date.now()}`;

beforeAll(async () => {
  await pool.query(
    `INSERT INTO users (business_id, name, username, email, password_hash, role, active)
     SELECT business_id, 'Temp', $1, $1 || '@test.invalid', $2, 'staff', false
       FROM users WHERE username = 'demo_owner'`,
    [TEMP, bcrypt.hashSync("temp123", 4)],
  );
});

// The wrong-password tests below are counted by the login limit; forget those counts.
const LOGINS_USED = ["demo_owner", "nobody_here", TEMP];

afterAll(async () => {
  await pool.query("DELETE FROM login_failures WHERE login = ANY($1)", [LOGINS_USED]);
  await pool.query("DELETE FROM users WHERE username = $1", [TEMP]);
  await pool.end();
});

describe("verifyLogin", () => {
  it("accepts the demo owner and the demo staff", async () => {
    expect(await verifyLogin("demo_owner", "owner123")).toMatchObject({ name: "Demo Owner" });
    expect(await verifyLogin("demo_staff", "staff123")).toMatchObject({ name: "Demo Staff" });
  });

  it("ignores capital letters and spaces around the username", async () => {
    expect(await verifyLogin("  DEMO_Owner ", "owner123")).not.toBeNull();
  });

  it("refuses a wrong password", async () => {
    expect(await verifyLogin("demo_owner", "staff123")).toBeNull();
  });

  it("refuses a username that is not a demo name", async () => {
    expect(await verifyLogin("nobody_here", "owner123")).toBeNull();
  });

  it("refuses a disabled user even with the right password", async () => {
    expect(await verifyLogin(TEMP, "temp123")).toBeNull();
  });

  it("refuses empty, too long and non-text input", async () => {
    expect(await verifyLogin("", "owner123")).toBeNull();
    expect(await verifyLogin("demo_owner", "")).toBeNull();
    expect(await verifyLogin("demo_owner", "x".repeat(201))).toBeNull();
    expect(await verifyLogin(undefined, "owner123")).toBeNull();
    expect(await verifyLogin(["demo_owner"], "owner123")).toBeNull();
  });

  it("uses a dummy hash as costly as the real ones", () => {
    expect(bcrypt.getRounds(DUMMY_HASH)).toBe(12);
  });
});
