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

const shortDay = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

// "2026-12-04" -> "4 Dec". Same idea as formatBusinessDay: read and print in UTC,
// so the date never moves.
export function formatShortDate(day: string): string {
  const parts = shortDay.formatToParts(new Date(`${day}T00:00:00Z`));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")} ${get("month")}`;
}

const dayAndClock = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "Asia/Bangkok",
});

// A moment -> "4 Dec, 22:14" on a Bangkok calendar and clock. For things that
// happened on an earlier day, where the time alone would not say which day.
export function formatDayAndTime(moment: Date): string {
  const parts = dayAndClock.formatToParts(moment);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")} ${get("month")}, ${get("hour")}:${get("minute")}`;
}

// The demo stores ingredient names in lower case ("pancetta"); a line starts with a capital.
export function capitalise(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

// Money, exact: "1090.00" -> "฿1,090", "189.50" -> "฿189.50". Works on the text
// itself (never a JavaScript decimal), and keeps satang only when there are some.
export function formatBaht(amount: string): string {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(amount.trim());
  if (!match) throw new Error(`Not an amount of money: ${amount}`);
  const [, sign, whole, decimals = ""] = match;
  const satang = decimals.padEnd(2, "0").slice(0, 2);
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${sign}฿${withCommas}${satang === "00" ? "" : `.${satang}`}`;
}

// A plus sign in front of a positive amount, so a raw difference is never read
// the wrong way round: "30 g" -> "+30 g", "4.3%" -> "+4.3%", "-0.2%" stays,
// and zero ("0 g", "0.0%") gets no sign. Works on the text, like formatBaht().
export function withSign(text: string): string {
  if (text.startsWith("-")) return text;
  const number = /^[\d,.]+/.exec(text)?.[0];
  if (number === undefined) throw new Error(`Not a number: ${text}`);
  return /^[0,.]+$/.test(number) ? text : `+${text}`;
}

// The same for money: "21784.40" -> "+฿21,784.40", "-75.00" -> "-฿75", "0" -> "฿0".
export function formatSignedBaht(amount: string): string {
  const text = formatBaht(amount);
  if (text.startsWith("-")) return text;
  return /^-?[0.]+$/.test(amount.trim()) ? text : `+${text}`;
}

const monthYear = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });

// "2026-11-01" -> "November 2026". Read and printed in UTC, like the other dates.
export function formatMonth(day: string): string {
  const parts = monthYear.formatToParts(new Date(`${day}T00:00:00Z`));
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("month")} ${get("year")}`;
}

// A whole number with thousands commas, on the text: "1234" -> "1,234", "-5" stays.
export function formatCount(count: string | number): string {
  const text = String(count).trim();
  if (!/^-?\d+$/.test(text)) throw new Error(`Not a whole number: ${text}`);
  return text.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

// How long the stock lasts, from days of stock left (lib/forecast.ts):
// 0 -> "under 1 day" ("out of stock" when there is none at all),
// 1 -> "about 1 day", 4 -> "about 4 days", the whole forecast (14) -> "14+ days",
// null -> "no forecast".
export function formatDaysLeft(daysLeft: number | null, forecastDays: number, stock: string): string {
  if (daysLeft === null) return "no forecast";
  if (daysLeft === 0) return /^0+(\.0+)?$/.test(stock.trim()) ? "out of stock" : "under 1 day";
  if (daysLeft >= forecastDays) return `${forecastDays}+ days`;
  return `about ${daysLeft} ${daysLeft === 1 ? "day" : "days"}`;
}
