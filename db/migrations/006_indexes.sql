CREATE INDEX idx_sales_business_sold_on        ON sales (business_id, sold_on);
CREATE INDEX idx_batches_ingredient_expires    ON ingredient_batches (ingredient_id, expires_at);
CREATE INDEX idx_stock_counts_ingredient_time  ON stock_counts (ingredient_id, counted_at);
CREATE INDEX idx_sales_menu_item               ON sales (menu_item_id);
CREATE INDEX idx_sales_upload                  ON sales (upload_id);
CREATE INDEX idx_recipes_ingredient            ON recipes (ingredient_id);
CREATE INDEX idx_users_business                ON users (business_id);
CREATE INDEX idx_audit_business_time           ON audit_log (business_id, at);
