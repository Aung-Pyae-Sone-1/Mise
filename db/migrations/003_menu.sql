CREATE TABLE menu_items (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  name        text NOT NULL,
  price       numeric(12,2) NOT NULL CHECK (price >= 0),
  active      boolean NOT NULL DEFAULT true,
  UNIQUE (business_id, name)
);

CREATE TABLE recipes (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  menu_item_id  bigint NOT NULL REFERENCES menu_items (id) ON DELETE CASCADE,
  ingredient_id bigint NOT NULL REFERENCES ingredients (id) ON DELETE RESTRICT,
  manual_qty    numeric(12,3) CHECK (manual_qty > 0),
  learned_qty   numeric(12,3) CHECK (learned_qty >= 0),
  UNIQUE (menu_item_id, ingredient_id)
);
