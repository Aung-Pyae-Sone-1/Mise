import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../lib/db";
import { clearSummaries, findSummaryPeriod, summaryNumbers, summaryPeriods } from "../lib/queries/summaries";
import { deleteUpload, importSales } from "../lib/queries/uploads";
import { createWorld, type World } from "./helpers/world";

// The numbers of a sales summary, the periods the owner may pick, and clearing
// summaries when sales change. Each world is a fresh pair of test businesses,
// with sales on fixed days long ago, so nothing depends on today's date.

const worlds: World[] = [];
afterAll(async () => {
  for (const w of worlds) await w.cleanup();
  await pool.end();
});

async function newWorld(label: string) {
  const w = await createWorld(label);
  worlds.push(w);
  return w;
}

const dish = async (businessId: number, name: string, price: number, active = true) =>
  (await pool.query("INSERT INTO menu_items (business_id, name, price, active) VALUES ($1, $2, $3, $4) RETURNING id",
    [businessId, name, price, active])).rows[0].id as number;

// One upload per day, like a real closing: { dishId: quantity }, at the menu price.
async function sellOn(businessId: number, userId: number, day: string, quantities: Record<number, number>) {
  const upload = (await pool.query(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, $3, $4, $4, 'imported') RETURNING id`,
    [businessId, userId, `sales_${day}.csv`, day],
  )).rows[0].id as number;
  for (const [menuItemId, quantity] of Object.entries(quantities)) {
    if (quantity === 0) continue;
    await pool.query(
      `INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
       SELECT $1, id, $2, $3, $4, price FROM menu_items WHERE id = $5`,
      [businessId, upload, day, quantity, Number(menuItemId)],
    );
  }
  return upload;
}

// Every day from..to (inclusive), as "YYYY-MM-DD".
function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

describe("a day and a week", () => {
  // Two full weeks, Monday 2 March to Sunday 15 March 2026. Every day:
  // Carbonara 10 x 400, Steak 5 x 1000, Tiramisu 4 x 200 (= 19 servings, 9,800 baht).
  // Sunday 15 March is different: Carbonara 12, Steak 2, Tiramisu 2.
  // Water is on the menu but never sells; Old Dish is switched off.
  let w: World;
  let a: number;
  beforeAll(async () => {
    w = await newWorld("sumday");
    a = w.ownerA.businessId;
    const carbonara = await dish(a, "Carbonara", 400);
    const steak = await dish(a, "Steak", 1000);
    const tiramisu = await dish(a, "Tiramisu", 200);
    await dish(a, "Water", 50);
    await dish(a, "Old Dish", 100, false);
    for (const day of days("2026-03-02", "2026-03-14")) {
      await sellOn(a, w.ownerA.id, day, { [carbonara]: 10, [steak]: 5, [tiramisu]: 4 });
    }
    await sellOn(a, w.ownerA.id, "2026-03-15", { [carbonara]: 12, [steak]: 2, [tiramisu]: 2 });
    // Another business sells on the same day: it must never be counted.
    await sellOn(w.ownerB.businessId, w.ownerB.id, "2026-03-15", { [w.menuItemB]: 100 });
  });

  it("offers the newest day and the finished weeks, but no unfinished month", async () => {
    expect(await summaryPeriods(a)).toEqual([
      { kind: "day", start: "2026-03-15", end: "2026-03-15" },
      { kind: "week", start: "2026-03-09", end: "2026-03-15" },
      { kind: "week", start: "2026-03-02", end: "2026-03-08" },
    ]);
  });

  it("finds an offered period and refuses any other", async () => {
    expect(await findSummaryPeriod(a, "week", "2026-03-09")).toEqual({ kind: "week", start: "2026-03-09", end: "2026-03-15" });
    expect(await findSummaryPeriod(a, "day", "2026-03-14")).toBeNull(); // not the newest day
    expect(await findSummaryPeriod(a, "week", "2026-03-10")).toBeNull(); // not a Monday
    expect(await findSummaryPeriod(a, "month", "2026-03-01")).toBeNull(); // March is not over
    expect(await findSummaryPeriod(w.ownerB.businessId, "week", "2026-03-02")).toBeNull(); // B sold nothing that week
  });

  it("compares the newest day with the same weekday one week before", async () => {
    const n = await summaryNumbers(a, { kind: "day", start: "2026-03-15", end: "2026-03-15" });
    expect(n).toMatchObject({
      days: 1, days_with_sales: 1,
      sales: "7200.00", servings: "16", // 12 x 400 + 2 x 1000 + 2 x 200; B's 100 servings are not counted
      earlier_start: "2026-03-08", earlier_end: "2026-03-08",
      earlier_sales: "9800.00", earlier_servings: "19",
      comparable: true,
      change_percent: "-26.5", // 7,200 / 9,800 - 1
    });
    expect(n.best).toEqual([
      { name: "Carbonara", servings: "12", sales: "4800.00" },
      { name: "Steak", servings: "2", sales: "2000.00" },
      { name: "Tiramisu", servings: "2", sales: "400.00" },
    ]);
    // Slowest: active dishes that are not best sellers, 0 included; Old Dish is switched off.
    expect(n.slowest).toEqual([{ name: "Water", servings: "0" }]);
    // Steak 5 -> 2 is a drop. Tiramisu 4 -> 2 is -50%, but from under 5 servings: too few to be news.
    expect(n.drops).toEqual([{ name: "Steak", servings: "2", earlier_servings: "5", change_percent: "-60.0" }]);
  });

  it("compares a week with the week before, and lists only real drops", async () => {
    const n = await summaryNumbers(a, { kind: "week", start: "2026-03-09", end: "2026-03-15" });
    expect(n).toMatchObject({
      days: 7, days_with_sales: 7,
      sales: "66000.00", servings: "130", // 6 x 9,800 + 7,200
      earlier_sales: "68600.00", earlier_servings: "133",
      change_percent: "-3.8",
    });
    // Steak 35 -> 32 is -8.6% and Tiramisu 28 -> 26 is -7.1%: under the 10% needed to be news.
    expect(n.drops).toEqual([]);
  });

  it("has no comparison when the earlier period has days without sales", async () => {
    const n = await summaryNumbers(a, { kind: "week", start: "2026-03-02", end: "2026-03-08" });
    expect(n).toMatchObject({ days_with_sales: 7, earlier_days_with_sales: 0, comparable: false, change_percent: null, drops: [] });
  });
});

describe("months", () => {
  // January 2026: Carbonara 10 x 400 every day (4,000 a day, 31 days).
  // February 2026: Carbonara 11 every day (4,400 a day, 28 days). Sunday 1 March: one more day.
  let w: World;
  let a: number;
  beforeAll(async () => {
    w = await newWorld("summonth");
    a = w.ownerA.businessId;
    const carbonara = await dish(a, "Carbonara", 400);
    for (const day of days("2026-01-01", "2026-01-31")) await sellOn(a, w.ownerA.id, day, { [carbonara]: 10 });
    for (const day of days("2026-02-01", "2026-03-01")) await sellOn(a, w.ownerA.id, day, { [carbonara]: 11 });
  });

  it("offers finished months and the last 4 finished weeks", async () => {
    const periods = await summaryPeriods(a);
    expect(periods.filter((p) => p.kind === "month")).toEqual([
      { kind: "month", start: "2026-02-01", end: "2026-02-28" },
      { kind: "month", start: "2026-01-01", end: "2026-01-31" },
    ]);
    // Sunday 1 March ends the week of 23 February, so that week is finished.
    expect(periods.filter((p) => p.kind === "week").map((p) => p.start)).toEqual([
      "2026-02-23", "2026-02-16", "2026-02-09", "2026-02-02",
    ]);
  });

  it("compares sales per day, so a short month is not made to look worse", async () => {
    const n = await summaryNumbers(a, { kind: "month", start: "2026-02-01", end: "2026-02-28" });
    expect(n).toMatchObject({
      days: 28, sales: "123200.00", average_per_day: "4400.00",
      earlier_start: "2026-01-01", earlier_end: "2026-01-31", earlier_days: 31,
      earlier_sales: "124000.00", earlier_average_per_day: "4000.00",
      change_percent: "10.0", // 4,400 vs 4,000 a day; the totals alone would say -0.6%
    });
  });
});

describe("a month with a missing day", () => {
  // January 2026 complete; February without 10 February. The data ends on
  // Saturday 28 February, in the middle of a week.
  let a: number;
  beforeAll(async () => {
    const w = await newWorld("summissing");
    a = w.ownerA.businessId;
    const carbonara = await dish(a, "Carbonara", 400);
    for (const day of days("2026-01-01", "2026-02-28")) {
      if (day !== "2026-02-10") await sellOn(a, w.ownerA.id, day, { [carbonara]: 10 });
    }
  });

  it("never offers the week that is still running", async () => {
    const periods = await summaryPeriods(a);
    expect(periods[0]).toEqual({ kind: "day", start: "2026-02-28", end: "2026-02-28" });
    // The week of Monday 23 February ends on Sunday 1 March, after the newest day.
    expect(periods.filter((p) => p.kind === "week").map((p) => p.start)).toEqual([
      "2026-02-16", "2026-02-09", "2026-02-02", "2026-01-26",
    ]);
    expect(periods.filter((p) => p.kind === "month").map((p) => p.start)).toEqual(["2026-02-01", "2026-01-01"]);
  });

  it("averages over the days that had sales, and makes no comparison", async () => {
    const feb = await summaryNumbers(a, { kind: "month", start: "2026-02-01", end: "2026-02-28" });
    // January is complete, but February itself misses a day: a missing upload must not look like a drop.
    expect(feb).toMatchObject({
      days: 28, days_with_sales: 27, sales: "108000.00", average_per_day: "4000.00",
      earlier_days_with_sales: 31, comparable: false, change_percent: null,
    });
  });
});

describe("clearing summaries when sales change", () => {
  let w: World;
  let a: number;
  let carbonara: number;
  beforeAll(async () => {
    w = await newWorld("sumclear");
    a = w.ownerA.businessId;
    carbonara = await dish(a, "Carbonara", 400);
  });

  const summary = (businessId: number, kind: string, start: string, end: string) =>
    pool.query(
      `INSERT INTO sales_summaries (business_id, kind, period_start, period_end, stats_json, summary_text, source, fallback_reason)
       VALUES ($1, $2, $3, $4, '{}', 'text', 'template', 'no_api_key')`,
      [businessId, kind, start, end],
    );
  const left = async (businessId: number) =>
    (await pool.query(
      "SELECT kind || ' ' || period_start AS s FROM sales_summaries WHERE business_id = $1 ORDER BY kind, period_start",
      [businessId],
    )).rows.map((r) => r.s);

  async function fill() {
    await pool.query("DELETE FROM sales_summaries WHERE business_id IN ($1, $2)", [a, w.ownerB.businessId]);
    await summary(a, "day", "2026-03-15", "2026-03-15"); // compared with Sunday 8 March
    await summary(a, "day", "2026-03-01", "2026-03-01"); // compared with 22 February
    await summary(a, "week", "2026-03-02", "2026-03-08"); // holds 8 March
    await summary(a, "week", "2026-03-09", "2026-03-15"); // compared with the week of 8 March
    await summary(a, "week", "2026-03-16", "2026-03-22"); // compared with 9-15 March
    await summary(a, "month", "2026-02-01", "2026-02-28");
    await summary(a, "month", "2026-03-01", "2026-03-31"); // holds 8 March
    await summary(a, "month", "2026-04-01", "2026-04-30"); // compared with March
    await summary(w.ownerB.businessId, "day", "2026-03-15", "2026-03-15");
  }

  it("removes every summary that used the changed days, and nothing else", async () => {
    await fill();
    await clearSummaries(pool, a, "2026-03-08", "2026-03-08");
    expect(await left(a)).toEqual(["day 2026-03-01", "month 2026-02-01", "week 2026-03-16"]);
    expect(await left(w.ownerB.businessId)).toEqual(["day 2026-03-15"]); // another business is never touched
  });

  it("runs inside an import, a replace and a delete", async () => {
    const row = (date: string) => ({ row: 2, date, name: "Carbonara", quantity: 3, price: null });

    await fill();
    const up = await importSales(a, w.ownerA.id, "late.csv", [row("2026-03-08")], [carbonara]);
    expect(await left(a)).toEqual(["day 2026-03-01", "month 2026-02-01", "week 2026-03-16"]);

    // Replace with a file for 1 March: the OLD day (8 March) and the NEW day both count.
    await fill();
    await importSales(a, w.ownerA.id, "fixed.csv", [row("2026-03-01")], [carbonara], up.id);
    expect(await left(a)).toEqual(["month 2026-02-01", "week 2026-03-16"]);

    await fill();
    expect(await deleteUpload(a, up.id)).toBe(true);
    // The upload now holds 1 March: its day, the week compared with it, March and April go.
    expect(await left(a)).toEqual(["day 2026-03-15", "month 2026-02-01", "week 2026-03-09", "week 2026-03-16"]);
  });

  it("keeps the summaries when an import fails, because nothing was changed", async () => {
    await fill();
    const before = await left(a);
    const off = await dish(a, "Switched Off", 100, false);
    await expect(importSales(a, w.ownerA.id, "bad.csv",
      [{ row: 2, date: "2026-03-08", name: "Switched Off", quantity: 1, price: null }], [off])).rejects.toThrow(/menu changed/);
    expect(await left(a)).toEqual(before);
  });
});
