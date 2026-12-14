import { pool, withTransaction } from "@/lib/db";
import { writeAudit } from "@/lib/queries/audit";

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

// Name, price or on/off. Every field that really changed gets an audit_log row,
// in the same transaction (a price change explains a change in margin later).
export async function updateMenuItem(
  businessId: number,
  userId: number,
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
    const after = updated.rows[0];
    await writeAudit(db, businessId, userId, "menu_item", id, [
      { field: "name", before: rows[0].name, after: after.name },
      { field: "price", before: rows[0].price, after: after.price },
      { field: "active", before: rows[0].active, after: after.active },
    ]);
    return after;
  });
}

// A dish "uses more than its recipe" when the learned amount of an ingredient is
// MORE than this many percent above the typed-in recipe amount (plan, section 2).
// Recipe learning is off by 3.0% on average and 9.7% at worst on the demo data,
// so a smaller limit would mark dishes that are fine.
export const OVER_RECIPE_LIMIT_PERCENT = 10;

export type RecipeLine = {
  ingredient_id: number;
  ingredient: string;
  unit: "g" | "ml" | "pcs";
  manual_qty: string | null;
  learned_qty: string | null;
  diff_percent: string | null; // learned vs recipe, "18.0" = 18.0% more; null if either is missing
  over_recipe: boolean; // the same rule as listOverRecipe(): more than the limit above the recipe
};

// null means: no such menu item in this business.
export async function getRecipe(businessId: number, menuItemId: number): Promise<RecipeLine[] | null> {
  if (!(await getMenuItem(businessId, menuItemId))) return null;
  // The difference is worked out here, in exact NUMERIC, so the dish page and the
  // home page (listOverRecipe) always agree to the last decimal.
  const { rows } = await pool.query<RecipeLine>(
    `SELECT r.ingredient_id, i.name AS ingredient, i.unit, r.manual_qty, r.learned_qty,
            round((r.learned_qty / r.manual_qty - 1) * 100, 1) AS diff_percent,
            COALESCE(r.learned_qty > r.manual_qty * (1 + $3::numeric / 100), false) AS over_recipe
       FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id
      WHERE r.menu_item_id = $1 AND r.business_id = $2
      ORDER BY i.name`,
    [menuItemId, businessId, OVER_RECIPE_LIMIT_PERCENT],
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


export type OverRecipeLine = {
  menu_item_id: number;
  dish: string;
  ingredient_id: number;
  ingredient: string;
  unit: "g" | "ml" | "pcs";
  manual_qty: string;
  learned_qty: string;
  over_percent: string; // "18.0" means 18.0% more than the recipe
};

// Every recipe line, across all dishes, where the kitchen really uses more than
// the recipe says: ONE query for the whole menu, not one per dish.
// Only lines with both amounts can be compared. The maths stays in NUMERIC, so
// exactly 10% is not marked, and 10.001% is.
export async function listOverRecipe(businessId: number): Promise<OverRecipeLine[]> {
  const { rows } = await pool.query<OverRecipeLine>(
    `SELECT m.id AS menu_item_id, m.name AS dish, i.id AS ingredient_id, i.name AS ingredient, i.unit,
            r.manual_qty, r.learned_qty,
            round((r.learned_qty / r.manual_qty - 1) * 100, 1) AS over_percent
       FROM recipes r
       JOIN menu_items m ON m.id = r.menu_item_id AND m.business_id = r.business_id
       JOIN ingredients i ON i.id = r.ingredient_id AND i.business_id = r.business_id
      WHERE r.business_id = $1
        AND m.active AND i.active
        AND r.manual_qty IS NOT NULL AND r.learned_qty IS NOT NULL
        AND r.learned_qty > r.manual_qty * (1 + $2::numeric / 100)
      ORDER BY r.learned_qty / r.manual_qty DESC, m.name, i.name`,
    [businessId, OVER_RECIPE_LIMIT_PERCENT],
  );
  return rows;
}

// How many recipe lines each dish has, for the menu list: typed-in lines, and
// lines the learning found. One query for the whole menu.
export async function recipeLineCounts(businessId: number): Promise<Map<number, { manual: number; learned: number }>> {
  const { rows } = await pool.query<{ menu_item_id: number; manual: number; learned: number }>(
    `SELECT menu_item_id, count(manual_qty)::int AS manual, count(learned_qty)::int AS learned
       FROM recipes WHERE business_id = $1 GROUP BY menu_item_id`,
    [businessId],
  );
  return new Map(rows.map((r) => [r.menu_item_id, { manual: r.manual, learned: r.learned }]));
}
