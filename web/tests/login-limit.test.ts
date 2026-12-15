import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { pool } from "../lib/db";
import { LOCK_MINUTES, MAX_FAILURES, verifyLogin } from "../lib/auth/verify-login";
import { findActiveUserById } from "../lib/queries/users";

// These tests check the limit itself, with temporary users. Only the two demo
// names may log in (lib/auth/demo-logins.ts), so here every name is let through.
// The name check has its own tests (tests/demo-logins.test.ts).
vi.mock("../lib/auth/demo-logins", () => ({ isDemoLogin: () => true }));

// Temporary users, created before the tests and deleted after them.
const stamp = Date.now();
const NAME = `test_limit_${stamp}`;
const OFF = `test_off_${stamp}`;
const GHOST = `test_ghost_${stamp}`; // a name with no user, like a demo name whose user is gone
const RIGHT = "right123";

async function failures(login: string) {
  const { rows } = await pool.query("SELECT failures FROM login_failures WHERE login = $1", [login]);
  return rows[0]?.failures ?? 0;
}

async function failTimes(login: string, n: number) {
  for (let i = 0; i < n; i++) expect(await verifyLogin(login, "wrong")).toBeNull();
}

beforeAll(async () => {
  const hash = bcrypt.hashSync(RIGHT, 4);
  for (const [name, active] of [[NAME, true], [OFF, false]] as const) {
    await pool.query(
      `INSERT INTO users (business_id, name, username, email, password_hash, role, active)
       SELECT business_id, 'Temp', $1, $1 || '@test.invalid', $2, 'staff', $3
         FROM users WHERE username = 'demo_owner'`,
      [name, hash, active],
    );
  }
});

beforeEach(async () => {
  await pool.query("DELETE FROM login_failures WHERE login = ANY($1)", [[NAME, GHOST]]);
});

afterAll(async () => {
  await pool.query("DELETE FROM login_failures WHERE login = ANY($1)", [[NAME, OFF, GHOST]]);
  await pool.query("DELETE FROM users WHERE username = ANY($1)", [[NAME, OFF]]);
  await pool.end();
});

describe("wrong-password limit", () => {
  it(`allows ${MAX_FAILURES - 1} wrong tries, and a right one clears them`, async () => {
    await failTimes(NAME, MAX_FAILURES - 1);
    expect(await failures(NAME)).toBe(MAX_FAILURES - 1);
    expect(await verifyLogin(NAME, RIGHT)).not.toBeNull();
    expect(await failures(NAME)).toBe(0);
  });

  it(`blocks the name after ${MAX_FAILURES} wrong tries, even with the right password`, async () => {
    await failTimes(NAME, MAX_FAILURES);
    expect(await verifyLogin(NAME, RIGHT)).toBeNull();
    expect(await verifyLogin(NAME.toUpperCase(), RIGHT)).toBeNull(); // capitals do not get around it
  });

  it("does not count tries while blocked", async () => {
    await failTimes(NAME, MAX_FAILURES + 3);
    expect(await failures(NAME)).toBe(MAX_FAILURES);
  });

  it(`lets the user in again after ${LOCK_MINUTES} minutes`, async () => {
    await failTimes(NAME, MAX_FAILURES);
    await pool.query(
      "UPDATE login_failures SET last_failed_at = now() - make_interval(mins => $2::int + 1) WHERE login = $1",
      [NAME, LOCK_MINUTES],
    );
    expect(await verifyLogin(NAME, RIGHT)).not.toBeNull();
  });

  it(`starts counting again when the last failure is older than ${LOCK_MINUTES} minutes`, async () => {
    await failTimes(NAME, MAX_FAILURES - 1);
    await pool.query("UPDATE login_failures SET last_failed_at = now() - interval '1 hour' WHERE login = $1", [NAME]);
    await failTimes(NAME, 1);
    expect(await failures(NAME)).toBe(1);
  });

  it("counts a name with no user too, so a block reveals nothing", async () => {
    await failTimes(GHOST, MAX_FAILURES);
    expect(await failures(GHOST)).toBe(MAX_FAILURES);
  });
});

describe("findActiveUserById", () => {
  it("returns role and business for an active user", async () => {
    const { rows } = await pool.query("SELECT id, business_id FROM users WHERE username = 'demo_owner'");
    expect(await findActiveUserById(rows[0].id)).toEqual({
      id: rows[0].id, businessId: rows[0].business_id, name: "Demo Owner", role: "owner",
    });
  });

  it("returns nothing for a disabled or unknown user", async () => {
    const { rows } = await pool.query("SELECT id FROM users WHERE username = $1", [OFF]);
    expect(await findActiveUserById(rows[0].id)).toBeNull();
    expect(await findActiveUserById(999999999)).toBeNull();
  });
});
