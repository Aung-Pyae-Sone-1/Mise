import { pool } from "@/lib/db";

// lower() runs in SQL, so the key is always written and read the same way.

export async function isLoginLocked(login: string, maxFailures: number, lockMinutes: number) {
  const { rows } = await pool.query<{ locked: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM login_failures
        WHERE login = lower($1)
          AND failures >= $2
          AND last_failed_at > now() - make_interval(mins => $3::int)
     ) AS locked`,
    [login, maxFailures, lockMinutes],
  );
  return rows[0].locked;
}

// One more failure. If the last failure was longer ago than lockMinutes,
// the count starts again at 1. ON CONFLICT makes this one atomic statement,
// so two logins at the same moment cannot lose a count.
export async function recordLoginFailure(login: string, lockMinutes: number) {
  await pool.query(
    `INSERT INTO login_failures (login, failures, last_failed_at)
     VALUES (lower($1), 1, now())
     ON CONFLICT (login) DO UPDATE SET
       failures = CASE
         WHEN login_failures.last_failed_at > now() - make_interval(mins => $2::int)
         THEN login_failures.failures + 1
         ELSE 1
       END,
       last_failed_at = now()`,
    [login, lockMinutes],
  );
  // Housekeeping: forget failures older than a day, so the table stays small.
  await pool.query(`DELETE FROM login_failures WHERE last_failed_at < now() - interval '1 day'`);
}

export async function clearLoginFailures(login: string) {
  await pool.query(`DELETE FROM login_failures WHERE login = lower($1)`, [login]);
}
