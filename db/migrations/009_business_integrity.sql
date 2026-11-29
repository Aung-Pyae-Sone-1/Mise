-- Rows of one business must never point at rows of another business.
-- Every link that carries a business_id now points at (id, business_id), so Postgres checks it.

ALTER TABLE ingredients ADD CONSTRAINT ingredients_id_business_key UNIQUE (id, business_id);
ALTER TABLE menu_items  ADD CONSTRAINT menu_items_id_business_key  UNIQUE (id, business_id);
ALTER TABLE uploads     ADD CONSTRAINT uploads_id_business_key     UNIQUE (id, business_id);

-- recipes: add business_id, fill it from the menu item, then make it required
ALTER TABLE recipes ADD COLUMN business_id bigint;
UPDATE recipes r SET business_id = m.business_id FROM menu_items m WHERE m.id = r.menu_item_id;
ALTER TABLE recipes ALTER COLUMN business_id SET NOT NULL;

ALTER TABLE recipes
  DROP CONSTRAINT recipes_menu_item_id_fkey,
  DROP CONSTRAINT recipes_ingredient_id_fkey,
  ADD CONSTRAINT recipes_menu_item_fk
    FOREIGN KEY (menu_item_id, business_id) REFERENCES menu_items (id, business_id) ON DELETE CASCADE,
  ADD CONSTRAINT recipes_ingredient_fk
    FOREIGN KEY (ingredient_id, business_id) REFERENCES ingredients (id, business_id) ON DELETE RESTRICT;

-- sales already has business_id
ALTER TABLE sales
  DROP CONSTRAINT sales_menu_item_id_fkey,
  DROP CONSTRAINT sales_upload_id_fkey,
  ADD CONSTRAINT sales_menu_item_fk
    FOREIGN KEY (menu_item_id, business_id) REFERENCES menu_items (id, business_id),
  ADD CONSTRAINT sales_upload_fk
    FOREIGN KEY (upload_id, business_id) REFERENCES uploads (id, business_id) ON DELETE CASCADE;
