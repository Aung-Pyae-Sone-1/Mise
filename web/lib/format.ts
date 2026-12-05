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
