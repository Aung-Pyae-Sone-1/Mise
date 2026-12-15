import bcrypt from "bcryptjs";
import { isDemoLogin } from "@/lib/auth/demo-logins";
import { clearLoginFailures, isLoginLocked, recordLoginFailure } from "@/lib/queries/login-failures";
import { findActiveUserByUsername } from "@/lib/queries/users";

// A real bcrypt hash (cost 12, like the demo users) of a password nobody uses.
// When a demo name has no active user (for example demo_staff switched off), we
// still check against this, so the answer takes as long as a wrong password.
// Names that are not demo names never get this far (see isDemoLogin below).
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

  // Only the two demo names can log in (lib/auth/demo-logins.ts). Any other name
  // is refused here: no database, no bcrypt, and it is not counted. It answers
  // faster than a demo name does, which is fine: the two names are public.
  if (!isDemoLogin(login)) return null;

  // Blocked: refuse without even checking the password, so guessing is pointless.
  if (await isLoginLocked(login, MAX_FAILURES, LOCK_MINUTES)) return null;

  const user = await findActiveUserByUsername(login);
  const passwordOk = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

  if (!user || !passwordOk) {
    // Counted for a demo name with no active user too, so a block does not reveal it.
    await recordLoginFailure(login, LOCK_MINUTES);
    return null;
  }

  await clearLoginFailures(login);
  return { id: String(user.id), name: user.name };
}
