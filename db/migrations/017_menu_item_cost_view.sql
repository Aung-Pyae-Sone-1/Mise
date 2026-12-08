-- Cost and margin of one serving of each dish (plan, section 2: Reports and dashboard).
--
--   recipe_cost = sum of (typed-in amount            x ingredient cost per unit)
--   real_cost   = sum of (learned amount, else typed x ingredient cost per unit)
--   margin      = menu price - real_cost
--
-- "Real" uses what recipe learning found the kitchen really uses. Where learning
-- found nothing for a line, the typed-in amount is used instead.
--
-- If ANY ingredient of the dish has no cost per unit, both costs and the margin
-- are NULL and that ingredient is named in missing_cost. A total that silently
-- skips an ingredient would look cheaper than the dish really is.
-- A dish without recipe lines has NULL costs too (nothing to add up).
-- Amounts are rounded to whole satang only at the end, so no rounding adds up.

CREATE VIEW v_menu_item_cost AS
WITH lines AS (
  SELECT m.business_id, m.id AS menu_item_id,
         count(r.id)                                              AS recipe_lines,
         count(r.manual_qty)                                      AS typed_lines,
         sum(r.manual_qty * i.cost_per_unit)                      AS recipe_cost,
         sum(COALESCE(r.learned_qty, r.manual_qty) * i.cost_per_unit) AS real_cost,
         -- names of ingredients without a cost; an empty list (never NULL) when all have one
         COALESCE(array_agg(i.name ORDER BY i.name)
                    FILTER (WHERE i.id IS NOT NULL AND i.cost_per_unit IS NULL), '{}') AS missing_cost
    FROM menu_items m
    LEFT JOIN recipes r     ON r.menu_item_id = m.id AND r.business_id = m.business_id
    LEFT JOIN ingredients i ON i.id = r.ingredient_id AND i.business_id = r.business_id
   GROUP BY m.business_id, m.id
), costs AS (
  SELECT l.business_id, l.menu_item_id, l.recipe_lines, l.missing_cost,
         -- unknown when an ingredient has no cost; a recipe cost needs a typed-in line
         CASE WHEN cardinality(l.missing_cost) = 0 AND l.typed_lines > 0  THEN round(l.recipe_cost, 2) END AS recipe_cost,
         CASE WHEN cardinality(l.missing_cost) = 0 AND l.recipe_lines > 0 THEN round(l.real_cost, 2)   END AS real_cost
    FROM lines l
)
SELECT c.business_id,
       c.menu_item_id,
       m.price,
       c.recipe_lines,
       c.missing_cost,
       c.recipe_cost,
       c.real_cost,
       m.price - c.real_cost                                         AS margin,
       round((m.price - c.real_cost) / NULLIF(m.price, 0) * 100, 1)  AS margin_percent
  FROM costs c
  JOIN menu_items m ON m.id = c.menu_item_id;
