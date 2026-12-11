import { describe, expect, it } from "vitest";
import type { SummaryNumbers } from "../lib/queries/summaries";
import { checkNumbers, summaryFacts, templateSummary } from "../lib/summary-text";

// Hand-made numbers, as summaryNumbers() returns them (the real query is tested
// in summaries.test.ts). Here only the words are checked.
const day: SummaryNumbers = {
  kind: "day", start: "2026-11-28", end: "2026-11-28", days: 1, days_with_sales: 1,
  sales: "72200.00", servings: "241", average_per_day: "72200.00",
  earlier_start: "2026-11-21", earlier_end: "2026-11-21", earlier_days: 1, earlier_days_with_sales: 1,
  earlier_sales: "90580.00", earlier_servings: "269", earlier_average_per_day: "90580.00",
  comparable: true, change_percent: "-20.3",
  best: [
    { name: "Ribeye Steak 300 g", servings: "13", sales: "14170.00" },
    { name: "Spaghetti Bolognese", servings: "26", sales: "9880.00" },
    { name: "House Red, bottle", servings: "8", sales: "9600.00" },
  ],
  slowest: [{ name: "Ribeye Steak 200 g", servings: "8" }, { name: "Tiramisu", servings: "1" }],
  drops: [{ name: "Ribeye Steak 200 g", servings: "8", earlier_servings: "21", change_percent: "-61.9" }],
};

const month: SummaryNumbers = {
  ...day,
  kind: "month", start: "2026-02-01", end: "2026-02-28", days: 28, days_with_sales: 28,
  sales: "123200.00", servings: "308", average_per_day: "4400.00",
  earlier_start: "2026-01-01", earlier_end: "2026-01-31", earlier_days: 31, earlier_days_with_sales: 31,
  earlier_sales: "124000.00", earlier_servings: "310", earlier_average_per_day: "4000.00",
  change_percent: "10.0", drops: [],
};

describe("summaryFacts", () => {
  it("formats the numbers of a day, ready to send", () => {
    expect(summaryFacts(day)).toEqual({
      kind: "day",
      period: "Saturday 28 November 2026",
      days_with_sales: "1 of 1 day",
      sales: "฿72,200",
      servings: "241",
      average_per_day: null,
      compared_with: { period: "Saturday 21 November 2026", sales: "฿90,580", servings: "269", average_per_day: null, change: "-20.3%" },
      no_comparison_because: null,
      best_sellers: [
        { dish: "Ribeye Steak 300 g", sales: "฿14,170", servings: "13" },
        { dish: "Spaghetti Bolognese", sales: "฿9,880", servings: "26" },
        { dish: "House Red, bottle", sales: "฿9,600", servings: "8" },
      ],
      slowest_sellers: [{ dish: "Ribeye Steak 200 g", servings: "8" }, { dish: "Tiramisu", servings: "1" }],
      biggest_drops: [{ dish: "Ribeye Steak 200 g", servings_before: "21", servings_now: "8", change: "-61.9%" }],
    });
  });

  it("names a week by its days and a month by its name, with averages for months", () => {
    expect(summaryFacts({ ...day, kind: "week", start: "2026-11-16", end: "2026-11-22",
      earlier_start: "2026-11-09", earlier_end: "2026-11-15", days: 7, days_with_sales: 7 }).period)
      .toBe("the week of Monday 16 November 2026 to Sunday 22 November 2026");
    const f = summaryFacts(month);
    expect(f).toMatchObject({ period: "February 2026", average_per_day: "฿4,400" });
    expect(f.compared_with).toMatchObject({ period: "January 2026", average_per_day: "฿4,000", change: "+10.0%" });
  });

  it("says why there is no comparison", () => {
    const none = { ...day, comparable: false, change_percent: null };
    expect(summaryFacts({ ...none, earlier_days_with_sales: 0 }))
      .toMatchObject({ compared_with: null, no_comparison_because: "sales for Saturday 21 November 2026 are missing" });
    expect(summaryFacts({ ...month, days_with_sales: 27, comparable: false, change_percent: null }).no_comparison_because)
      .toBe("this period has days without sales");
  });
});

describe("templateSummary", () => {
  it("writes a day in plain sentences", () => {
    expect(templateSummary(summaryFacts(day))).toBe(
      "Sales on Saturday 28 November 2026: ฿72,200 from 241 servings. " +
      "That is -20.3% compared with Saturday 21 November 2026 (฿90,580). " +
      "Best sellers: Ribeye Steak 300 g (฿14,170), Spaghetti Bolognese (฿9,880) and House Red, bottle (฿9,600). " +
      "Slowest: Ribeye Steak 200 g (8 servings) and Tiramisu (1 serving). " +
      "Biggest drops: Ribeye Steak 200 g, 21 to 8 servings (-61.9%).",
    );
  });

  it("writes a month with its days and its average per day", () => {
    expect(templateSummary(summaryFacts(month))).toBe(
      "Sales in February 2026: ฿123,200 from 308 servings, with sales on 28 of 28 days, an average of ฿4,400 a day. " +
      "That is +10.0% a day compared with January 2026 (฿4,000 a day). " +
      "Best sellers: Ribeye Steak 300 g (฿14,170), Spaghetti Bolognese (฿9,880) and House Red, bottle (฿9,600). " +
      "Slowest: Ribeye Steak 200 g (8 servings) and Tiramisu (1 serving).",
    );
  });

  it("says when there is no comparison, and leaves out empty lists", () => {
    const text = templateSummary(summaryFacts({ ...day, comparable: false, change_percent: null, earlier_days_with_sales: 0, drops: [], slowest: [] }));
    expect(text).toContain("No comparison: sales for Saturday 21 November 2026 are missing.");
    expect(text).not.toContain("Slowest");
    expect(text).not.toContain("Biggest drops");
  });

  it("always passes its own number check", () => {
    for (const n of [day, month, { ...day, comparable: false, change_percent: null }]) {
      const facts = summaryFacts(n);
      expect(checkNumbers(templateSummary(facts), facts)).toEqual({ ok: true, unknown: [] });
    }
  });
});

describe("checkNumbers", () => {
  const facts = summaryFacts(day);

  it("accepts numbers copied from the facts, also written a little differently", () => {
    const text = "Sales were ฿72,200.00 on Saturday 28 November, down 20.3% on the week before. " +
      "Ribeye Steak 300 g led with ฿14,170. The top 3 dishes made most of it.";
    expect(checkNumbers(text, facts)).toEqual({ ok: true, unknown: [] });
  });

  it("refuses a number that is not in the facts", () => {
    expect(checkNumbers("Sales were ฿72,500.", facts)).toEqual({ ok: false, unknown: ["฿72,500"] });
    expect(checkNumbers("That is 162,780 baht over two Saturdays.", facts)).toEqual({ ok: false, unknown: ["162,780"] }); // a sum it made up
  });

  it("refuses a rounded percentage or a small amount of money, even under 10", () => {
    expect(checkNumbers("Sales fell 20% on last week.", facts).unknown).toEqual(["20%"]);
    expect(checkNumbers("Tiramisu dropped 7%.", facts).unknown).toEqual(["7%"]);
    expect(checkNumbers("Water earned ฿5.", facts).unknown).toEqual(["฿5"]);
  });
});
