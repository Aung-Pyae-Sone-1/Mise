CREATE TABLE ingredients (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id   bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  name          text NOT NULL,
  unit          text NOT NULL CHECK (unit IN ('g', 'ml', 'pcs')),
  cost_per_unit numeric(12,4) CHECK (cost_per_unit >= 0),
  min_level     numeric(12,3),
  max_level     numeric(12,3),
  active        boolean NOT NULL DEFAULT true,
  updated_by    bigint REFERENCES users (id),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name),
  CHECK (min_level <= max_level)
);

CREATE TABLE ingredient_batches (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ingredient_id bigint NOT NULL REFERENCES ingredients (id) ON DELETE CASCADE,
  qty_received  numeric(12,3) NOT NULL CHECK (qty_received > 0),
  qty_remaining numeric(12,3) NOT NULL CHECK (qty_remaining >= 0),
  unit_cost     numeric(12,4) CHECK (unit_cost >= 0),
  received_at   date NOT NULL DEFAULT current_date,
  expires_at    date,
  CHECK (qty_remaining <= qty_received),
  CHECK (expires_at IS NULL OR expires_at >= received_at)
);

CREATE TABLE stock_counts (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ingredient_id bigint NOT NULL REFERENCES ingredients (id) ON DELETE CASCADE,
  counted_qty   numeric(12,3) NOT NULL CHECK (counted_qty >= 0),
  counted_at    timestamptz NOT NULL DEFAULT now(),
  counted_by    bigint REFERENCES users (id)
);
