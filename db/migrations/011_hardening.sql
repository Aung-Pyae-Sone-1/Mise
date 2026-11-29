-- Logins: Ann@x.com and ann@x.com are the same person.
CREATE UNIQUE INDEX users_email_lower_key    ON users (lower(email));
CREATE UNIQUE INDEX users_username_lower_key ON users (lower(username));

-- A recipe row must say something.
ALTER TABLE recipes ADD CONSTRAINT recipes_has_quantity CHECK (manual_qty IS NOT NULL OR learned_qty IS NOT NULL);

-- A delivery date must always be supplied by the app (the database clock runs in UTC, not Bangkok time).
ALTER TABLE ingredient_batches ALTER COLUMN received_at DROP DEFAULT;

-- Indexes on foreign keys that get joined, and for the upload history list.
CREATE INDEX idx_uploads_business_created  ON uploads (business_id, created_at);
CREATE INDEX idx_uploads_uploaded_by       ON uploads (uploaded_by);
CREATE INDEX idx_stock_counts_counted_by   ON stock_counts (counted_by);
CREATE INDEX idx_ingredients_updated_by    ON ingredients (updated_by);
CREATE INDEX idx_audit_user                ON audit_log (user_id);
