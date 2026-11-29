-- Price at the time of sale, so a later menu price change never rewrites old revenue.
ALTER TABLE sales ADD COLUMN unit_price numeric(12,2);
UPDATE sales s SET unit_price = m.price FROM menu_items m WHERE m.id = s.menu_item_id;
ALTER TABLE sales ALTER COLUMN unit_price SET NOT NULL;
ALTER TABLE sales ADD CONSTRAINT sales_unit_price_check CHECK (unit_price >= 0);
