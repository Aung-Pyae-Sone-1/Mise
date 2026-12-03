-- Where a batch came from. A 'correction' batch is made when a stock count finds
-- more than the batches say (step 6). Daily usage must not count it as a delivery.
ALTER TABLE ingredient_batches
  ADD COLUMN source text NOT NULL DEFAULT 'delivery'
    CHECK (source IN ('delivery', 'correction'));

-- A correction is not a real delivery, so it has no expiry date of its own.
ALTER TABLE ingredient_batches
  ADD CONSTRAINT batches_correction_no_expiry CHECK (source = 'delivery' OR expires_at IS NULL);
