import { pool } from "../../lib/db";

// Builds two small test businesses, each with an owner and a staff member,
// and removes them again afterwards. The demo data is never touched.
// Business B exists only so we can check that A can never see or change it.

export type TestUser = { id: number; businessId: number };
export type World = {
  ownerA: TestUser;
  staffA: TestUser;
  ownerB: TestUser;
  ingredientB: number;
  menuItemB: number;
  cleanup: () => Promise<void>;
};

export async function createWorld(label: string): Promise<World> {
  const stamp = `${label}_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
  const business = async (name: string) =>
    (await pool.query("INSERT INTO businesses (name) VALUES ($1) RETURNING id", [name])).rows[0].id as number;
  const user = async (businessId: number, username: string, role: "owner" | "staff"): Promise<TestUser> => {
    const { rows } = await pool.query(
      `INSERT INTO users (business_id, name, username, email, password_hash, role)
       VALUES ($1, $2, $2, $2 || '@test.invalid', 'not-a-hash', $3) RETURNING id`,
      [businessId, username, role],
    );
    return { id: rows[0].id, businessId };
  };

  const a = await business(`Test A ${stamp}`);
  const b = await business(`Test B ${stamp}`);
  const ownerA = await user(a, `owner_a_${stamp}`, "owner");
  const staffA = await user(a, `staff_a_${stamp}`, "staff");
  const ownerB = await user(b, `owner_b_${stamp}`, "owner");
  const ingredientB = (await pool.query(
    "INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'Secret sauce', 'ml') RETURNING id", [b],
  )).rows[0].id as number;
  const menuItemB = (await pool.query(
    "INSERT INTO menu_items (business_id, name, price) VALUES ($1, 'Secret dish', 100) RETURNING id", [b],
  )).rows[0].id as number;

  return {
    ownerA, staffA, ownerB, ingredientB, menuItemB,
    cleanup: async () => {
      // recipes first: they block deleting an ingredient (RESTRICT).
      await pool.query("DELETE FROM recipes WHERE business_id = ANY($1)", [[a, b]]);
      await pool.query("DELETE FROM businesses WHERE id = ANY($1)", [[a, b]]); // the rest cascades
    },
  };
}
