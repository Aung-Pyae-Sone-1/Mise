import { describe, expect, it } from "vitest";
import {
  formatBaht, formatBusinessDay, formatClockTime, formatCount, formatDayAndTime, formatExpiresIn, formatMonth, formatShortDate,
  formatSignedBaht, withSign,
} from "../lib/format";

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

describe("formatDayAndTime", () => {
  it("uses the Bangkok calendar: 17:30 UTC is already the next day there", () => {
    expect(formatDayAndTime(new Date("2026-12-04T15:14:00Z"))).toBe("4 Dec, 22:14");
    expect(formatDayAndTime(new Date("2026-12-04T17:30:00Z"))).toBe("5 Dec, 00:30");
  });
});

describe("formatShortDate", () => {
  it("writes day and short month, and never moves the day", () => {
    expect(formatShortDate("2026-12-04")).toBe("4 Dec");
    expect(formatShortDate("2026-01-01")).toBe("1 Jan");
    expect(formatShortDate("2026-12-31")).toBe("31 Dec");
  });
});

describe("formatBaht", () => {
  it("writes baht with commas, and satang only when there are some", () => {
    expect(formatBaht("1090.00")).toBe("฿1,090");
    expect(formatBaht("189.50")).toBe("฿189.50");
    expect(formatBaht("1234567.05")).toBe("฿1,234,567.05");
    expect(formatBaht("80")).toBe("฿80");
    expect(formatBaht("0.00")).toBe("฿0");
  });

  it("refuses text that is not money", () => {
    expect(() => formatBaht("12 baht")).toThrow();
  });
});

describe("withSign and formatSignedBaht", () => {
  it("puts a plus in front of positive amounts only", () => {
    expect(withSign("30 g")).toBe("+30 g");
    expect(withSign("0.180 kg")).toBe("+0.180 kg"); // small, but not zero
    expect(withSign("1,250 ml")).toBe("+1,250 ml");
    expect(withSign("4.3%")).toBe("+4.3%");
    expect(withSign("-0.2%")).toBe("-0.2%");
    expect(withSign("0 g")).toBe("0 g");
    expect(withSign("0.0%")).toBe("0.0%");
  });

  it("does the same for baht", () => {
    expect(formatSignedBaht("21784.40")).toBe("+฿21,784.40");
    expect(formatSignedBaht("-75.00")).toBe("-฿75");
    expect(formatSignedBaht("0.00")).toBe("฿0");
    expect(formatSignedBaht("0")).toBe("฿0");
    expect(formatSignedBaht("0.01")).toBe("+฿0.01");
  });
});

describe("formatMonth", () => {
  it("writes the month and year, never moving to another month", () => {
    expect(formatMonth("2026-11-01")).toBe("November 2026");
    expect(formatMonth("2026-01-01")).toBe("January 2026");
    expect(formatMonth("2026-12-31")).toBe("December 2026");
  });
});

describe("formatCount", () => {
  it("adds thousands commas to whole numbers", () => {
    expect(formatCount("212")).toBe("212");
    expect(formatCount(1234)).toBe("1,234");
    expect(formatCount("1234567")).toBe("1,234,567");
    expect(formatCount("-5")).toBe("-5");
  });

  it("refuses anything that is not a whole number", () => {
    expect(() => formatCount("1.5")).toThrow();
    expect(() => formatCount("")).toThrow();
  });
});
