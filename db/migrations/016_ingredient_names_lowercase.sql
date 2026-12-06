-- Ingredient names are stored in lower case only ("basil"), so "Basil" and
-- "basil" can never both exist in one business. The website shows them with a capital.

-- Stop with a clear message if lowering would make two names of one business the same.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM ingredients GROUP BY business_id, lower(name) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Two ingredients of one business differ only in capital letters. Rename one, then run the migration again.';
  END IF;
END $$;

UPDATE ingredients SET name = lower(name) WHERE name <> lower(name);

-- The rule itself, in the database: no code path can store a capital again.
ALTER TABLE ingredients ADD CONSTRAINT ingredients_name_lowercase CHECK (name = lower(name));
