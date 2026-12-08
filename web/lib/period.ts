// The report periods the pages offer: the last 7 or the last 28 days.
// Kept apart from the SQL so the choice from the address bar can be checked on its own.

export const PERIOD_DAYS = [7, 28] as const;
export type PeriodDays = (typeof PERIOD_DAYS)[number];

// "?days=28" -> 28. Anything else (missing, "abc", "30", ["7", "28"]) -> 7,
// so a hand-typed address can never ask the database for some other period.
export function parsePeriodDays(value: string | string[] | undefined): PeriodDays {
  return value === "28" ? 28 : 7;
}
