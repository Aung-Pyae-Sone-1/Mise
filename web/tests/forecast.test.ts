import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { pool } from "../lib/db";
import { daysOfStock, FORECAST_DAYS, forecastNote, stockForecast } from "../lib/forecast";
import { formatDaysLeft, formatShortDate } from "../lib/format";
import { willRunOut } from "../lib/levels";
import { forecastRecipes, latestSalesRun, salesInRun } from "../lib/queries/forecast";
import { days, dish, sellOn } from "./helpers/sales";
import { createWorld, type World } from "./helpers/world";

// The forecast: which history is sent, the rule for days of stock left, and
// what the pages get when the ML service answers, refuses or is off.
// The service is replaced by a stand-in fetch; it has its own tests in ml/tests.

const worlds: World[] = [];
afterAll(async () => {
  for (const w of worlds) await w.cleanup();
  await pool.end();
});
afterEach(() => vi.restoreAllMocks());
async function newWorld(label: string) {
  const w = await createWorld(label);
  worlds.push(w);
  return w;
}

describe("daysOfStock", () => {
  it("counts the whole days the stock covers, day by day", () => {
    expect(daysOfStock("1000", [300, 300, 300, 300])).toBe(3); // 900 after day 3, 1200 after day 4
    expect(daysOfStock("1000", [300, 300, 400, 300])).toBe(3); // exactly 1000: day 3 is still covered
    expect(daysOfStock("1000", [300, 800, 100])).toBe(1); // a busy Saturday ends it early
    expect(daysOfStock("200", [300, 10])).toBe(0); // not even the first day
    expect(daysOfStock("5000", [100, 100])).toBe(2); // the whole forecast: "14+" with 14 days
  });

  it("is exact with decimals, never thrown off by JavaScript sums", () => {
    // 0.1 + 0.2 is 0.30000000000000004 in JavaScript; in thousandths it is 300.
    expect(daysOfStock("0.3", [0.1, 0.2, 0.1])).toBe(2);
    expect(daysOfStock("1000.000", [333.334, 333.333, 333.333, 1])).toBe(3);
    // 2.007 * 1000 is 2007.0000000000002 in JavaScript: without rounding to whole
    // thousandths, a day that uses exactly the stock would look not covered.
    expect(daysOfStock("2.007", [2.007, 1])).toBe(1);
  });

  it("gives no number when nothing uses the ingredient", () => {
    expect(daysOfStock("1000", [0, 0, 0])).toBeNull();
  });
});

describe("the words and the red level", () => {
  it("words days left, and turns red under 3 days", () => {
    expect([0, 1, 4, 13, 14].map((d) => formatDaysLeft(d, 14, "250.000"))).toEqual(
      ["under 1 day", "about 1 day", "about 4 days", "about 13 days", "14+ days"]);
    expect(formatDaysLeft(null, 14, "250")).toBe("no forecast");
    expect(formatDaysLeft(0, 14, "0")).toBe("out of stock");
    expect(formatDaysLeft(0, 14, "0.000")).toBe("out of stock");
    expect(formatDaysLeft(0, 14, "0.001")).toBe("under 1 day");
    expect([0, 1, 2, 3, 14, null].map(willRunOut)).toEqual([true, true, true, false, false, false]);
  });
});

describe("the history sent to the service", () => {
  // Bread sells 1-10 January, then (after a gap on 11 January) every day from
  // 12 January to 31 March. Cake is off the menu and only sold on 1 April.
  let a: number;
  let bread: number;
  let cake: number;
  let w: World;
  beforeAll(async () => {
    w = await newWorld("fchist");
    a = w.ownerA.businessId;
    bread = await dish(a, "Bread", 50);
    cake = await dish(a, "Cake", 90);
    for (const day of days("2026-01-01", "2026-03-31")) {
      if (day !== "2026-01-11") await sellOn(a, w.ownerA.id, day, { [bread]: 10 });
    }
    await sellOn(a, w.ownerA.id, "2026-03-31", { [bread]: 2 }); // a second file for the same day
    await sellOn(a, w.ownerA.id, "2026-04-01", { [cake]: 5 });
    await pool.query("UPDATE menu_items SET active = false WHERE id = $1", [cake]);
    await sellOn(w.ownerB.businessId, w.ownerB.id, "2026-04-02", { [w.menuItemB]: 1 }); // another business
  });

  it("is the latest unbroken run, at most 56 days, of days when active dishes sold", async () => {
    // 1 April only has Cake (off the menu), so the run ends on 31 March; 56 days back is 4 February.
    expect(await latestSalesRun(a)).toEqual({ first_day: "2026-02-04", last_day: "2026-03-31", days: 56 });
  });

  it("stops at the newest gap", async () => {
    const w2 = await newWorld("fcgap");
    const b2 = w2.ownerA.businessId;
    const soup = await dish(b2, "Soup", 80);
    for (const day of days("2026-01-01", "2026-01-30")) {
      if (day !== "2026-01-21") await sellOn(b2, w2.ownerA.id, day, { [soup]: 3 });
    }
    expect(await latestSalesRun(b2)).toEqual({ first_day: "2026-01-22", last_day: "2026-01-30", days: 9 });
    expect(await latestSalesRun(w2.ownerB.businessId)).toBeNull(); // no sales at all
  });

  it("holds servings per active dish per day, files of the same day added together", async () => {
    const run = (await latestSalesRun(a))!;
    const rows = await salesInRun(a, run);
    expect(rows).toHaveLength(56);
    expect(rows.every((r) => r.menu_item_id === bread)).toBe(true);
    expect(rows.at(-1)).toEqual({ menu_item_id: bread, day: "2026-03-31", qty: 12 });
  });

  it("uses the real recipe amount: learned where found, else typed in", async () => {
    const add = (name: string) =>
      pool.query("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, $2, 'g') RETURNING id", [a, name]).then((r) => r.rows[0].id as number);
    const flour = await add("flour");
    const yeast = await add("yeast");
    const old = await add("old flour");
    await pool.query("UPDATE ingredients SET active = false WHERE id = $1", [old]);
    await pool.query(
      `INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty, learned_qty) VALUES
         ($1, $2, $3, 100, 112.5), ($1, $2, $4, 5, NULL), ($1, $5, $3, 50, NULL), ($1, $2, $6, 10, NULL)`,
      [a, bread, flour, yeast, cake, old],
    );
    expect(await forecastRecipes(a)).toEqual([
      { ingredient_id: flour, menu_item_id: bread, qty: "112.500" }, // learned wins
      { ingredient_id: yeast, menu_item_id: bread, qty: "5.000" },
      // Cake (off the menu) and old flour (switched off) are left out
    ]);
  });
});

describe("stockForecast", () => {
  let a: number;
  let flour: number;
  let salt: number;
  beforeAll(async () => {
    process.env.ML_SERVICE_URL = "http://ml.test";
    const w = await newWorld("fcstock");
    a = w.ownerA.businessId;
    const bread = await dish(a, "Bread", 50);
    for (const day of days("2026-03-01", "2026-03-28")) await sellOn(a, w.ownerA.id, day, { [bread]: 10 });
    const add = (name: string) =>
      pool.query("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, $2, 'g') RETURNING id", [a, name]).then((r) => r.rows[0].id as number);
    flour = await add("flour");
    salt = await add("salt");
    await pool.query("INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty) VALUES ($1, $2, $3, 100)", [a, bread, flour]);
  });

  // The service's answer: flour 1,000 g a day, 2,000 g on the holiday (day 3); salt is in no recipe.
  const answer = () => ({
    holiday_factor: 1.3,
    days: days("2026-03-29", "2026-04-11").map((day, i) => ({
      day, is_holiday: i === 2, items: [], ingredients: [{ ingredient_id: flour, qty: i === 2 ? 2000 : 1000 }],
    })),
  });

  it("sends the history and the recipes, and gives days left and the week's use", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(answer()));
    const f = await stockForecast(a, [{ id: flour, stock: "3500.000" }, { id: salt, stock: "800.000" }]);

    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe("http://ml.test/forecast");
    const sent = JSON.parse(String(init.body));
    expect(sent.horizon_days).toBe(FORECAST_DAYS);
    expect(sent.sales).toHaveLength(28);
    expect(sent.sales[0]).toEqual({ menu_item_id: expect.any(Number), day: "2026-03-01", qty: 10 });
    expect(sent.recipes).toEqual([{ ingredient_id: flour, menu_item_id: expect.any(Number), qty: 100 }]);

    expect(f.status).toBe("ok");
    if (f.status !== "ok") return;
    expect(f).toMatchObject({ last_sales_day: "2026-03-28", first_day: "2026-03-29" });
    // 3,500 g: after day 1, 1,000 used; after day 2, 2,000; the holiday (day 3) takes it to 4,000 > 3,500. Two whole days.
    expect(f.ingredients.get(flour)).toEqual({ days_left: 2, week_use: "8000.000" });
    expect(f.ingredients.get(salt)).toEqual({ days_left: null, week_use: "0.000" });
  });

  it("asks nothing when there is too little history or no recipe", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    const w = await newWorld("fcshort");
    const b = w.ownerA.businessId;
    const tea = await dish(b, "Tea", 30);
    for (const day of days("2026-03-01", "2026-03-20")) await sellOn(b, w.ownerA.id, day, { [tea]: 1 });
    expect(await stockForecast(b, [])).toEqual({ status: "no_recipes" });
    await pool.query("DELETE FROM sales WHERE business_id = $1 AND sold_on = '2026-03-10'", [b]);
    expect(await stockForecast(b, [])).toEqual({ status: "not_enough_history", days: 10 });
    expect(await stockForecast(w.ownerB.businessId, [])).toEqual({ status: "no_sales" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("is unavailable, never an error, when the service is off, refuses or answers wrongly", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const stocks = [{ id: flour, stock: "3500" }];
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new TypeError("fetch failed"));
    expect(await stockForecast(a, stocks)).toEqual({ status: "unavailable" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ detail: "2 day(s) missing" }, { status: 422 }));
    expect(await stockForecast(a, stocks)).toEqual({ status: "unavailable" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json({ ...answer(), days: answer().days.slice(0, 7) }));
    expect(await stockForecast(a, stocks)).toEqual({ status: "unavailable" });
  });

  it("says where the forecast comes from, or why there is none", () => {
    expect(forecastNote({ status: "ok", last_sales_day: "2026-03-28", first_day: "2026-03-29", ingredients: new Map() }, formatShortDate))
      .toBe("Forecast from sales up to 28 Mar, with the stock on record now.");
    expect(forecastNote({ status: "not_enough_history", days: 10 }, formatShortDate))
      .toBe("Not enough sales history for a forecast yet: 10 of 14 days in a row.");
    expect(forecastNote({ status: "unavailable" }, formatShortDate)).toMatch(/^Forecast unavailable/);
  });
});
