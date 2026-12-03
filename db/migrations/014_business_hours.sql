-- Opening hours and the closing window (when staff upload sales and count stock).
-- Times are Bangkok time. Closing after midnight is allowed (open 17:00, close 01:00).
ALTER TABLE businesses
  ADD COLUMN opens_at  time NOT NULL DEFAULT '11:00',
  ADD COLUMN closes_at time NOT NULL DEFAULT '22:00',
  ADD COLUMN closing_window_minutes integer NOT NULL DEFAULT 60
    CHECK (closing_window_minutes BETWEEN 15 AND 180);

ALTER TABLE businesses
  ADD CONSTRAINT businesses_hours_whole_minutes
    CHECK (date_trunc('minute', opens_at::interval) = opens_at::interval
       AND date_trunc('minute', closes_at::interval) = closes_at::interval),
  ADD CONSTRAINT businesses_opens_differs_from_closes CHECK (opens_at <> closes_at),
  -- open hours + closing window must end before the next opening
  ADD CONSTRAINT businesses_window_before_opening CHECK (
    (extract(epoch FROM closes_at - opens_at)::int / 60 + 1440) % 1440 + closing_window_minutes < 1440
  );

-- THE BUSINESS DAY
-- A business day ends at midnight, or when the closing window ends if that is later.
-- business_day_offset is how far past midnight that is:
--   close 22:00, window 60 min  -> window ends 23:00, before midnight -> offset 0
--   close 23:30, window 60 min  -> window ends 00:30                  -> offset 30 min
--   close 01:00 (after midnight), window 60 min -> ends 02:00          -> offset 120 min
-- A moment belongs to the business day of (Bangkok time - offset).
-- This is the ONLY place the rule is written; the app and the views all call it.

CREATE FUNCTION business_day_offset(p_business_id bigint) RETURNS interval
LANGUAGE sql STABLE AS $$
  SELECT make_interval(mins => CASE
           WHEN closes_at < opens_at THEN close_min + closing_window_minutes
           WHEN close_min + closing_window_minutes > 1440 THEN close_min + closing_window_minutes - 1440
           ELSE 0
         END)
    FROM (SELECT opens_at, closes_at, closing_window_minutes,
                 extract(epoch FROM closes_at)::int / 60 AS close_min
            FROM businesses WHERE id = p_business_id) b
$$;

-- Which business day a moment belongs to.
CREATE FUNCTION business_day(p_business_id bigint, p_at timestamptz) RETURNS date
LANGUAGE sql STABLE AS $$
  SELECT ((p_at AT TIME ZONE 'Asia/Bangkok') - business_day_offset(p_business_id))::date
$$;

-- The moment a business day begins. Day D lasts from business_day_start(D)
-- until business_day_start(D + 1).
CREATE FUNCTION business_day_start(p_business_id bigint, p_day date) RETURNS timestamptz
LANGUAGE sql STABLE AS $$
  SELECT (p_day + business_day_offset(p_business_id)) AT TIME ZONE 'Asia/Bangkok'
$$;
