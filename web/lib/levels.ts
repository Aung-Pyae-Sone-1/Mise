// When a number deserves attention. The rules live here once, so the home page
// and the inventory page can never disagree.

// The 7-day expiry list is coloured by days left (plan, section 2):
// 0-2 days red, 3-5 orange, 6-7 no colour.
export type ExpiryLevel = "urgent" | "soon" | "later";

export function expiryLevel(daysLeft: number): ExpiryLevel {
  if (daysLeft <= 2) return "urgent";
  if (daysLeft <= 5) return "soon";
  return "later";
}

// Below the owner's minimum level. No minimum set means it is never "low".
// Number() is safe for COMPARING these values: they have at most 3 decimals, and
// turning two such texts into numbers never swaps which one is bigger.
export function isBelowMinimum(stock: string, minLevel: string | null): boolean {
  return minLevel !== null && Number(stock) < Number(minLevel);
}

// Red "will run out": the stock covers fewer than this many whole days of
// forecast use (plan, section 2). No delivery schedule is stored, so this is a
// plain warning to order soon. No forecast (null) is never red.
export const RUN_OUT_DAYS = 3;

export function willRunOut(daysLeft: number | null): boolean {
  return daysLeft !== null && daysLeft < RUN_OUT_DAYS;
}
