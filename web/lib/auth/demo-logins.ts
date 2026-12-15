// This version of Mise is a public demo with exactly two accounts, and their
// names are printed on the login page. Any other name is refused at once, before
// the database or bcrypt are used, so a flood of made-up names costs almost
// nothing (docs/security.md).
//
// Before more accounts are added (the Team feature), remove this check: until
// then, a new account cannot log in.
export const DEMO_LOGINS: readonly string[] = ["demo_owner", "demo_staff"];

// login: already trimmed. Capitals do not matter, like the database's own check
// (lower(username)), so "Demo_Owner" still logs in.
export function isDemoLogin(login: string): boolean {
  return DEMO_LOGINS.includes(login.toLowerCase());
}
