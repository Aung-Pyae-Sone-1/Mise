import bcrypt from "bcryptjs";
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from "@/lib/queries/login-failures";
import { findActiveUserByUsername } from "@/lib/queries/users";

// A real bcrypt hash (cost 12, like the demo users) of a password nobody uses.
// When the username does not exist we still check against this, so a wrong
// username takes as long as a wrong password. Otherwise the response time
// would tell an attacker which usernames exist.
export const DUMMY_HASH = "$2b$12$1capDqcwJqBO5M/ct9doQu1RqSgOdMitWxPp4Jo5V28dtCdT5pBmi";

const MAX_USERNAME = 100;
const MAX_PASSWORD = 200;

// After MAX_FAILURES wrong tries (each within LOCK_MINUTES of the last one),
// the login name is blocked for LOCK_MINUTES.
export const MAX_FAILURES = 5;
export const LOCK_MINUTES = 15;

export type LoginUser = { id: string; name: string };

// Returns the user if the username and password are right, otherwise null.
// It never says WHICH one was wrong, or that the name is blocked: all of that
// would help an attacker.
export async function verifyLogin(username: unknown, password: unknown): Promise<LoginUser | null> {
  if (typeof username !== "string" || typeof password !== "string") return null;

  const login = username.trim();
  if (login === "" || login.length > MAX_USERNAME) return null;
  if (password === "" || password.length > MAX_PASSWORD) return null;

  // Blocked: refuse without even checking the password, so guessing is pointless.
  if (await isLoginLocked(login, MAX_FAILURES, LOCK_MINUTES)) return null;

  const user = await findActiveUserByUsername(login);
  const passwordOk = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

  if (!user || !passwordOk) {
    // Counted for unknown names too, so a block does not reveal that a name exists.
    await recordLoginFailure(login, LOCK_MINUTES);
    return null;
  }

  await clearLoginFailures(login);
  return { id: String(user.id), name: user.name };
}
