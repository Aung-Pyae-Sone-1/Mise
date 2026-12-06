import { describe, expect, it } from "vitest";
import { formatBusinessDay, formatClockTime, formatExpiresIn, formatShortDate } from "../lib/format";

describe("formatBusinessDay", () => {
  it("writes the day out in full", () => {
    expect(formatBusinessDay("2026-12-05")).toBe("Saturday 5 December 2026");
  });

  it("never moves to another day, whatever the computer's time zone", () => {
    // The first and last day of a year are where a time zone shift shows most.
    expect(formatBusinessDay("2026-01-01")).toBe("Thursday 1 January 2026");
    expect(formatBusinessDay("2026-12-31")).toBe("Thursday 31 December 2026");
  });
});

describe("formatExpiresIn", () => {
  it("says today, tomorrow, or how many days", () => {
    expect(formatExpiresIn(0)).toBe("expires today");
    expect(formatExpiresIn(1)).toBe("expires tomorrow");
    expect(formatExpiresIn(4)).toBe("expires in 4 days");
  });
});

describe("formatClockTime", () => {
  it("shows Bangkok time, 24-hour", () => {
    expect(formatClockTime(new Date("2026-12-05T16:00:00Z"))).toBe("23:00");
    expect(formatClockTime(new Date("2026-12-05T17:30:00Z"))).toBe("00:30");
  });
});

describe("formatShortDate", () => {
  it("writes day and short month, and never moves the day", () => {
    expect(formatShortDate("2026-12-04")).toBe("4 Dec");
    expect(formatShortDate("2026-01-01")).toBe("1 Jan");
    expect(formatShortDate("2026-12-31")).toBe("31 Dec");
  });
});
