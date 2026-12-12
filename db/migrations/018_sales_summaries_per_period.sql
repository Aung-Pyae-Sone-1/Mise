-- Phase 6: a sales summary belongs to a PERIOD (one day, a finished week or a
-- finished month), not to one upload. A week or a month is made of many uploads.
--
-- The old sales_summaries table (004) was never written to by the app, so it is
-- replaced instead of altered. To be safe, this stops if it holds any rows, so
-- nothing is ever thrown away without a person deciding to.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM sales_summaries) THEN
    RAISE EXCEPTION 'sales_summaries is not empty; migration 018 would delete its rows. Stop and check them first.';
  END IF;
END $$;

DROP TABLE sales_summaries;

CREATE TABLE sales_summaries (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id     bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  kind            text NOT NULL CHECK (kind IN ('day', 'week', 'month')),
  period_start    date NOT NULL,
  period_end      date NOT NULL,
  stats_json      jsonb NOT NULL,   -- exactly the facts the text was written from
  summary_text    text NOT NULL CHECK (btrim(summary_text) <> ''),
  source          text NOT NULL CHECK (source IN ('llm', 'template')),
  model           text,             -- which Claude model wrote it (llm rows only)
  fallback_reason text CHECK (fallback_reason IN ('no_api_key', 'daily_limit', 'api_error', 'number_check')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, kind, period_start),

  -- The period must match its kind. Written with extract() and date + interval,
  -- which never depend on the session's time zone (date_trunc on a date does).
  CONSTRAINT sales_summaries_period CHECK (
       (kind = 'day'   AND period_end = period_start)
    OR (kind = 'week'  AND extract(isodow FROM period_start) = 1      -- a Monday
                       AND period_end = period_start + 6)             -- to Sunday
    OR (kind = 'month' AND extract(day FROM period_start) = 1         -- the 1st
                       AND period_end = (period_start + interval '1 month')::date - 1)  -- to the month's last day
  ),

  -- Claude's text names its model; a template names why Claude was not used.
  CONSTRAINT sales_summaries_source_detail CHECK (
       (source = 'llm'      AND model IS NOT NULL AND fallback_reason IS NULL)
    OR (source = 'template' AND model IS NULL     AND fallback_reason IS NOT NULL)
  )
);

-- How many times Claude was called, per business per business day, for the
-- daily cost limit. One row per day, counted up with an atomic upsert.
CREATE TABLE llm_usage (
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  day         date NOT NULL,
  calls       integer NOT NULL CHECK (calls > 0),
  PRIMARY KEY (business_id, day)
);
