import { describe, expect, it } from "vitest";
import type { SummaryPeriod } from "../lib/queries/summaries";
import { FALLBACK_TEXT, periodLabel, pickSummary, templateNext } from "../lib/summary-choice";

// The card's choice from the address bar (?summary=week&start=...).
const periods: SummaryPeriod[] = [
  { kind: "day", start: "2026-11-28", end: "2026-11-28" },
  { kind: "week", start: "2026-11-16", end: "2026-11-22" },
  { kind: "week", start: "2026-11-09", end: "2026-11-15" },
  { kind: "month", start: "2026-10-01", end: "2026-10-31" },
];

describe("pickSummary", () => {
  it("shows the newest day when nothing is asked for", () => {
    expect(pickSummary(periods, undefined, undefined)).toEqual({ kind: "day", options: [periods[0]], chosen: periods[0] });
  });

  it("shows the newest week, or the week asked for", () => {
    expect(pickSummary(periods, "week", undefined).chosen).toEqual(periods[1]);
    expect(pickSummary(periods, "week", "2026-11-09").chosen).toEqual(periods[2]);
    expect(pickSummary(periods, "week", undefined).options).toEqual([periods[1], periods[2]]);
  });

  it("never picks a period that is not offered, whatever the address says", () => {
    expect(pickSummary(periods, "week", "2026-11-10").chosen).toEqual(periods[1]); // not a Monday: newest week
    expect(pickSummary(periods, "week", "2026-11-28").chosen).toEqual(periods[1]); // a day's date, not a week's
    expect(pickSummary(periods, "year", "2026-01-01")).toMatchObject({ kind: "day", chosen: periods[0] });
    expect(pickSummary(periods, ["week", "month"], undefined).kind).toBe("day"); // ?summary=week&summary=month
  });

  it("chooses nothing when there is no period of that kind yet", () => {
    expect(pickSummary(periods.slice(0, 1), "month", undefined)).toEqual({ kind: "month", options: [], chosen: null });
    expect(pickSummary([], undefined, undefined)).toEqual({ kind: "day", options: [], chosen: null });
  });
});

describe("templateNext", () => {
  // Decided by whether a key is set NOW, never by the reason stored with the
  // summary: one written before the key was added must still be retryable.
  it("offers Claude again when a key is set, and says a key is needed when none is", () => {
    expect(templateNext(true)).toBe("retry");
    expect(templateNext(false)).toBe("add_key");
  });
});

describe("periodLabel and FALLBACK_TEXT", () => {
  it("names each kind of period", () => {
    expect(periodLabel(periods[0])).toBe("Saturday 28 November 2026");
    expect(periodLabel(periods[1])).toBe("16 Nov to 22 Nov");
    expect(periodLabel(periods[3])).toBe("October 2026");
  });

  it("explains every reason the template was used", () => {
    expect(Object.keys(FALLBACK_TEXT).sort()).toEqual(["api_error", "daily_limit", "no_api_key", "number_check"]);
  });
});
