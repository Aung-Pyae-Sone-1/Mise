// Today's date in Bangkok as "YYYY-MM-DD" (en-CA happens to format dates that way).
// The server and the database may run in UTC, so never use new Date() alone for a day.
// Step 5 replaces this with the business day, which can end after midnight.
export function todayInBangkok(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}
