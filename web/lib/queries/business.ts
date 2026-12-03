import { pool } from "@/lib/db";

// The business-day rule itself lives in SQL (migration 014: business_day()),
// so the app, the views and the reports can never disagree about it.

export type Hours = {
  opens_at: string; // "11:00"
  closes_at: string; // "22:00"
  closing_window_minutes: number;
};

export async function getHours(businessId: number): Promise<Hours> {
  const { rows } = await pool.query<Hours>(
    `SELECT to_char(opens_at, 'HH24:MI') AS opens_at,
            to_char(closes_at, 'HH24:MI') AS closes_at,
            closing_window_minutes
       FROM businesses WHERE id = $1`,
    [businessId],
  );
  return rows[0];
}

export async function setHours(businessId: number, hours: Hours): Promise<Hours> {
  await pool.query(
    `UPDATE businesses SET opens_at = $2, closes_at = $3, closing_window_minutes = $4 WHERE id = $1`,
    [businessId, hours.opens_at, hours.closes_at, hours.closing_window_minutes],
  );
  return getHours(businessId);
}

// "Today" for this business, as "YYYY-MM-DD". `at` is only for tests.
export async function currentBusinessDay(businessId: number, at: Date = new Date()): Promise<string> {
  const { rows } = await pool.query<{ day: string }>(`SELECT business_day($1, $2) AS day`, [businessId, at]);
  return rows[0].day;
}

export type ClosingStatus = {
  business_day: string;
  window_starts_at: Date;
  window_ends_at: Date;
  state: "before" | "open" | "after"; // where `at` is compared with the closing window
  sales_uploaded: boolean;
  ingredients_counted: number;
  ingredients_total: number;
  done: boolean;
};

// What still has to happen before the day is closed. The screen asks every
// minute; when state is "open" and done is false, staff see the reminder.
export async function getClosingStatus(businessId: number, at: Date = new Date()): Promise<ClosingStatus> {
  const { rows } = await pool.query<ClosingStatus>(
    `WITH day AS (
       SELECT business_day($1, $2) AS d
     ), win AS (
       -- the window starts at closing time; closing before opening means after midnight
       SELECT ((day.d + b.closes_at + CASE WHEN b.closes_at < b.opens_at THEN interval '1 day' ELSE interval '0' END)
                AT TIME ZONE 'Asia/Bangkok') AS starts_at,
              b.closing_window_minutes AS minutes
         FROM businesses b, day WHERE b.id = $1
     ), counted AS (
       -- active ingredients with at least one count during this business day
       SELECT count(DISTINCT i.id) AS n
         FROM day
         JOIN ingredients i ON i.business_id = $1 AND i.active
         JOIN stock_counts c ON c.ingredient_id = i.id
        WHERE c.counted_at >= business_day_start($1, day.d)
          AND c.counted_at <  business_day_start($1, day.d + 1)
     )
     SELECT day.d AS business_day,
            win.starts_at AS window_starts_at,
            win.starts_at + make_interval(mins => win.minutes) AS window_ends_at,
            CASE WHEN $2 < win.starts_at THEN 'before'
                 WHEN $2 < win.starts_at + make_interval(mins => win.minutes) THEN 'open'
                 ELSE 'after' END AS state,
            EXISTS (SELECT 1 FROM uploads u
                     WHERE u.business_id = $1 AND u.status = 'imported'
                       AND day.d BETWEEN u.period_start AND u.period_end) AS sales_uploaded,
            counted.n AS ingredients_counted,
            (SELECT count(*) FROM ingredients WHERE business_id = $1 AND active) AS ingredients_total
       FROM day, win, counted`,
    [businessId, at],
  );
  const s = rows[0];
  return { ...s, done: s.sales_uploaded && s.ingredients_counted >= s.ingredients_total };
}
