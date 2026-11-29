-- Stock that leaves the shelf without being cooked: thrown away, lost, or a count correction.
-- Recipe learning needs this: real use = start stock + deliveries + adjustments - end stock.
CREATE TABLE stock_adjustments (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ingredient_id bigint NOT NULL REFERENCES ingredients (id) ON DELETE CASCADE,
  qty_change    numeric(12,3) NOT NULL CHECK (qty_change <> 0),
  reason        text NOT NULL CHECK (reason IN ('discard', 'loss', 'correction')),
  adjusted_on   date NOT NULL,
  created_by    bigint REFERENCES users (id),
  note          text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  -- discard and loss only remove stock; only a correction can add stock
  CHECK (reason = 'correction' OR qty_change < 0)
);

CREATE INDEX idx_adjustments_ingredient_date ON stock_adjustments (ingredient_id, adjusted_on);
CREATE INDEX idx_adjustments_created_by      ON stock_adjustments (created_by);
