// How dates and numbers look on screen. One place, so every page shows them the same way.

const dayParts = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

// A business day comes from Postgres as "2026-12-05", with no time and no time zone.
// Read it as midnight UTC and print it in UTC, so no time zone can move it to
// another day: "Saturday 5 December 2026".
// The parts are joined by hand, because Node versions disagree on the punctuation
// ("Saturday, 5 December" or "Saturday 5 December").
export function formatBusinessDay(day: string): string {
  const parts = dayParts.formatToParts(new Date(`${day}T00:00:00Z`));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("weekday")} ${get("day")} ${get("month")} ${get("year")}`;
}

// 0 -> "expires today", 1 -> "expires tomorrow", 4 -> "expires in 4 days".
export function formatExpiresIn(daysLeft: number): string {
  if (daysLeft === 0) return "expires today";
  if (daysLeft === 1) return "expires tomorrow";
  return `expires in ${daysLeft} days`;
}

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Bangkok", // the app's times are Bangkok time (plan, section 2)
});

// A moment -> "23:00" on a Bangkok clock, whatever the server's own time zone.
export function formatClockTime(moment: Date): string {
  return clock.format(moment);
}
