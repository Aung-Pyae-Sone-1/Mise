import bcrypt from "bcryptjs";
import { findActiveUserByUsername } from "@/lib/queries/users";

// A real bcrypt hash (cost 12, like the demo users) of a password nobody uses.
// When the username does not exist we still check against this, so a wrong
// username takes as long as a wrong password. Otherwise the response time
// would tell an attacker which usernames exist.
export const DUMMY_HASH = "$2b$12$1capDqcwJqBO5M/ct9doQu1RqSgOdMitWxPp4Jo5V28dtCdT5pBmi";

const MAX_USERNAME = 100;
const MAX_PASSWORD = 200;

export type LoginUser = { id: string; name: string };

// Returns the user if the username and password are right, otherwise null.
// It never says WHICH one was wrong: that would also help an attacker.
export async function verifyLogin(username: unknown, password: unknown): Promise<LoginUser | null> {
  if (typeof username !== "string" || typeof password !== "string") return null;

  const login = username.trim();
  if (login === "" || login.length > MAX_USERNAME) return null;
  if (password === "" || password.length > MAX_PASSWORD) return null;

  const user = await findActiveUserByUsername(login);
  const passwordOk = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

  if (!user || !passwordOk) return null;
  return { id: String(user.id), name: user.name };
}
