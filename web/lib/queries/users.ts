import { pool } from "@/lib/db";

export type Role = "owner" | "staff";

export type LoginRow = {
  id: number;
  name: string;
  password_hash: string;
};

export type ActiveUser = {
  id: number;
  businessId: number;
  name: string;
  role: Role;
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

// Called on every request: the session only proves WHO you are.
// Whether you are still active, your role and your business come from here.
export async function findActiveUserById(id: number): Promise<ActiveUser | null> {
  const { rows } = await pool.query<ActiveUser>(
    `SELECT id, business_id AS "businessId", name, role
       FROM users
      WHERE id = $1
        AND active`,
    [id],
  );
  return rows[0] ?? null;
}
