import { pool, withTransaction } from "@/lib/db";

export type MenuItem = { id: number; name: string; price: string; active: boolean };

const COLUMNS = `id, name, price, active`;

export async function listMenuItems(businessId: number) {
  const { rows } = await pool.query<MenuItem>(
    `SELECT ${COLUMNS} FROM menu_items WHERE business_id = $1 ORDER BY active DESC, name`,
    [businessId],
  );
  return rows;
}

export async function getMenuItem(businessId: number, id: number) {
  const { rows } = await pool.query<MenuItem>(
    `SELECT ${COLUMNS} FROM menu_items WHERE id = $1 AND business_id = $2`,
    [id, businessId],
  );
  return rows[0] ?? null;
}

export async function createMenuItem(businessId: number, input: { name: string; price: string }) {
  const { rows } = await pool.query<MenuItem>(
    `INSERT INTO menu_items (business_id, name, price) VALUES ($1, $2, $3) RETURNING ${COLUMNS}`,
    [businessId, input.name, input.price],
  );
  return rows[0];
}

export async function updateMenuItem(
  businessId: number,
  id: number,
  patch: Partial<{ name: string; price: string; active: boolean }>,
) {
  return withTransaction(async (db) => {
    const { rows } = await db.query<MenuItem>(
      `SELECT ${COLUMNS} FROM menu_items WHERE id = $1 AND business_id = $2 FOR UPDATE`,
      [id, businessId],
    );
    if (!rows[0]) return null;
    const next = { ...rows[0], ...patch };
    const updated = await db.query<MenuItem>(
      `UPDATE menu_items SET name = $3, price = $4, active = $5
        WHERE id = $1 AND business_id = $2 RETURNING ${COLUMNS}`,
      [id, businessId, next.name, next.price, next.active],
    );
    return updated.rows[0];
  });
}

export type RecipeLine = {
  ingredient_id: number;
  ingredient: string;
  unit: string;
  manual_qty: string | null;
  learned_qty: string | null;
};

// null means: no such menu item in this business.
export async function getRecipe(businessId: number, menuItemId: number): Promise<RecipeLine[] | null> {
  if (!(await getMenuItem(businessId, menuItemId))) return null;
  const { rows } = await pool.query<RecipeLine>(
    `SELECT r.ingredient_id, i.name AS ingredient, i.unit, r.manual_qty, r.learned_qty
       FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id
      WHERE r.menu_item_id = $1 AND r.business_id = $2
      ORDER BY i.name`,
    [menuItemId, businessId],
  );
  return rows;
}

// Add or change one line of a recipe. The SELECT finds the pair only if the
// menu item and an ACTIVE ingredient both belong to this business; otherwise
// nothing is written. ON CONFLICT turns a second save into an update.
export async function setRecipeQty(businessId: number, menuItemId: number, ingredientId: number, manualQty: string) {
  const { rows } = await pool.query<{ manual_qty: string }>(
    `INSERT INTO recipes (menu_item_id, ingredient_id, business_id, manual_qty)
     SELECT m.id, i.id, m.business_id, $4
       FROM menu_items m JOIN ingredients i ON i.business_id = m.business_id
      WHERE m.id = $1 AND i.id = $2 AND m.business_id = $3 AND i.active
     ON CONFLICT (menu_item_id, ingredient_id) DO UPDATE SET manual_qty = EXCLUDED.manual_qty
     RETURNING manual_qty`,
    [menuItemId, ingredientId, businessId, manualQty],
  );
  return rows[0] ?? null;
}

// Remove the typed-in quantity. If recipe learning has a value for this line,
// keep the row (only manual_qty becomes empty); otherwise delete the row.
// Both happen in one statement, so it is all or nothing.
export async function removeRecipeQty(businessId: number, menuItemId: number, ingredientId: number) {
  const { rows } = await pool.query<{ n: number }>(
    `WITH cleared AS (
       UPDATE recipes SET manual_qty = NULL
        WHERE menu_item_id = $1 AND ingredient_id = $2 AND business_id = $3
          AND manual_qty IS NOT NULL AND learned_qty IS NOT NULL
        RETURNING 1
     ), deleted AS (
       DELETE FROM recipes
        WHERE menu_item_id = $1 AND ingredient_id = $2 AND business_id = $3
          AND learned_qty IS NULL
        RETURNING 1
     )
     SELECT (SELECT count(*) FROM cleared) + (SELECT count(*) FROM deleted) AS n`,
    [menuItemId, ingredientId, businessId],
  );
  return rows[0].n > 0;
}
