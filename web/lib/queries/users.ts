import { pool } from "@/lib/db";

export type LoginRow = {
  id: number;
  name: string;
  password_hash: string;
};

// lower() on both sides: "Demo_Owner" and "demo_owner" are the same login.
// It also matches the unique index users_username_lower_key, so Postgres can use it.
export async function findActiveUserByUsername(username: string): Promise<LoginRow | null> {
  const { rows } = await pool.query<LoginRow>(
    `SELECT id, name, password_hash
       FROM users
      WHERE lower(username) = lower($1)
        AND active`,
    [username],
  );
  return rows[0] ?? null;
}
