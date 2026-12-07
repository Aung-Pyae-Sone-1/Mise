import { pool } from "@/lib/db";
import type { Unit } from "@/lib/units";
import type { Period } from "@/lib/queries/periods";

// Cost and margin per dish (plan, section 2: Reports and dashboard). The sums
// live in the view v_menu_item_cost (migration 017); these functions only read it.
// Money stays text (exact NUMERIC), never a JavaScript number.

export type MenuItemCost = {
  menu_item_id: number;
  price: string;
  recipe_lines: number;
  missing_cost: string[]; // ingredients without a cost per unit; then every cost below is null
  recipe_cost: string | null; // one serving, typed-in amounts
  real_cost: string | null; // one serving, learned amounts where found
  margin: string | null; // price - real cost
  margin_percent: string | null; // "81.4"; null when the price is 0
};

const COLUMNS = `menu_item_id, price, recipe_lines::int AS recipe_lines, missing_cost,
                 recipe_cost, real_cost, margin, margin_percent`;

// Every dish of the business, for the menu list: ONE query, not one per dish.
export async function listMenuCosts(businessId: number): Promise<Map<number, MenuItemCost>> {
  const { rows } = await pool.query<MenuItemCost>(
    `SELECT ${COLUMNS} FROM v_menu_item_cost WHERE business_id = $1`,
    [businessId],
  );
  return new Map(rows.map((r) => [r.menu_item_id, r]));
}

// One dish. null means: no such dish in this business.
export async function getMenuItemCost(businessId: number, menuItemId: number): Promise<MenuItemCost | null> {
  const { rows } = await pool.query<MenuItemCost>(
    `SELECT ${COLUMNS} FROM v_menu_item_cost WHERE business_id = $1 AND menu_item_id = $2`,
    [businessId, menuItemId],
  );
  return rows[0] ?? null;
}

export type DishUse = { ingredient_id: number; ingredient: string; unit: Unit; qty: string };

export type DishPeriod = {
  servings: number; // servings sold in the period
  sales: string; // baht taken for them: quantity x price at the time of sale
  // servings x (real cost - recipe cost): what using more (or less) than the
  // recipe cost in the period. Negative when the kitchen uses less. null when
  // either cost is unknown.
  over_use_cost: string | null;
  used: DishUse[]; // estimated: servings x the real amount per serving, in whole g, ml or pcs
};

// What one dish sold and used in a period. null means: no such dish in this business.
export async function getDishPeriod(businessId: number, menuItemId: number, period: Period): Promise<DishPeriod | null> {
  const { rows } = await pool.query<Omit<DishPeriod, "used">>(
    `WITH sold AS (
       SELECT COALESCE(sum(quantity), 0)::int            AS servings,
              COALESCE(sum(quantity * unit_price), 0)    AS sales
         FROM sales
        WHERE business_id = $1 AND menu_item_id = $2 AND sold_on BETWEEN $3 AND $4
     ), extra AS (
       -- per serving, unrounded: (learned, else typed) - typed, in baht
       SELECT sum((COALESCE(r.learned_qty, r.manual_qty) - COALESCE(r.manual_qty, 0)) * i.cost_per_unit) AS per_serving
         FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id AND i.business_id = r.business_id
        WHERE r.business_id = $1 AND r.menu_item_id = $2
     )
     SELECT sold.servings, sold.sales,
            CASE WHEN c.recipe_cost IS NOT NULL AND c.real_cost IS NOT NULL
                 THEN round(sold.servings * extra.per_serving, 2) END AS over_use_cost
       FROM v_menu_item_cost c, sold, extra
      WHERE c.business_id = $1 AND c.menu_item_id = $2`,
    [businessId, menuItemId, period.from, period.to],
  );
  if (!rows[0]) return null; // the view has a row for every dish, so none means "not this business"
  const totals = rows[0];

  const used = await pool.query<DishUse>(
    `SELECT i.id AS ingredient_id, i.name AS ingredient, i.unit,
            round($3::int * COALESCE(r.learned_qty, r.manual_qty)) AS qty -- an estimate: whole g, ml or pcs
       FROM recipes r JOIN ingredients i ON i.id = r.ingredient_id AND i.business_id = r.business_id
      WHERE r.business_id = $1 AND r.menu_item_id = $2
      ORDER BY i.name`,
    [businessId, menuItemId, totals.servings],
  );
  return { ...totals, used: used.rows };
}
