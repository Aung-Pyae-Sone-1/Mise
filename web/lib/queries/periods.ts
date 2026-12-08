import { pool } from "@/lib/db";
import type { PeriodDays } from "@/lib/period";

export type Period = {
  from: string; // first day, "2026-11-22"
  to: string; // last day, "2026-11-28"
  days: PeriodDays;
};

// A report period ENDS on the last day this business has uploaded sales for.
// Sales arrive once a day at closing, so a period ending "today" would show a
// fake drop every afternoon. The page says which day it ends on.
// null means: no sales uploaded yet, so there is nothing to report.
export async function reportPeriod(businessId: number, days: PeriodDays): Promise<Period | null> {
  const { rows } = await pool.query<{ from: string; to: string }>(
    `SELECT max(sold_on) - ($2::int - 1) AS "from", max(sold_on) AS "to"
       FROM sales WHERE business_id = $1
     HAVING max(sold_on) IS NOT NULL`,
    [businessId, days],
  );
  return rows[0] ? { from: rows[0].from, to: rows[0].to, days } : null;
}
