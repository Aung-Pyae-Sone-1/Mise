import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { HttpError } from "../lib/auth/authorize";
import { pool } from "../lib/db";
import { FORECAST_DAYS, stockForecast } from "../lib/forecast";
import { applyCutoff } from "../lib/learning";
import { forecastUse, learnRecipes } from "../lib/ml";
import { listIngredients } from "../lib/queries/ingredients";
import { learningInput } from "../lib/queries/learning";

// Contract test: the web app against the REAL ML service, not a stand-in.
// Every other web test replaces the service with a fake fetch, so if lib/ml.ts
// and the FastAPI service stopped agreeing on the JSON (a renamed field, a new
// required value, another error format), those tests would still pass. This file
// catches that.
//
// It runs only when ML_CONTRACT_URL is set: vitest.config.mts leaves this file
// out otherwise, so a plain `npm test` needs no ML service. The "contract" job in
// CI starts the service and sets the address.
// It needs the committed demo seed, and it only READS the demo business: nothing
// is saved, so it is safe on any database that holds the seed.

let biz: number;

beforeAll(async () => {
  process.env.ML_SERVICE_URL = process.env.ML_CONTRACT_URL; // lib/ml.ts reads it on every call
  const { rows } = await pool.query("SELECT id FROM businesses WHERE name = 'Mise Trattoria'");
  if (rows.length !== 1) throw new Error("The contract test needs the demo seed (db/seeds/001_demo.sql)");
  biz = rows[0].id;
});
afterAll(() => pool.end());

describe("web app ↔ real ML service", () => {
  it("learns the demo recipes through the app's own code path", async () => {
    const input = await learningInput(biz);
    const result = await learnRecipes(input.usage, input.sales);

    // the shape lib/ml.ts expects (LearnResult)
    expect(result.recipes.length).toBeGreaterThan(0);
    for (const r of result.recipes) {
      expect(Number.isInteger(r.ingredient_id) && Number.isInteger(r.menu_item_id)).toBe(true);
      expect(typeof r.qty === "number" && r.qty >= 0).toBe(true);
    }
    const ingredientIds = new Set(input.usage.map((u) => u.ingredient_id));
    expect(result.fits.map((f) => f.ingredient_id).sort()).toEqual([...ingredientIds].sort());

    // the documented result on the demo data (docs/ml.md): 28 values kept after
    // the noise cutoff, and Carbonara uses about 19.6% more pancetta than its recipe
    const kept = applyCutoff(result.recipes, input.usage, input.sales);
    expect(kept).toHaveLength(28);
    const { rows } = await pool.query(
      `SELECT r.menu_item_id, r.ingredient_id, r.manual_qty::float8 AS manual
         FROM recipes r
         JOIN menu_items m ON m.id = r.menu_item_id
         JOIN ingredients i ON i.id = r.ingredient_id
        WHERE r.business_id = $1 AND m.name = 'Spaghetti Carbonara' AND i.name = 'pancetta'`,
      [biz],
    );
    const pancetta = kept.find((k) => k.menu_item_id === rows[0].menu_item_id && k.ingredient_id === rows[0].ingredient_id);
    expect(pancetta).toBeDefined();
    expect(((pancetta!.qty / rows[0].manual - 1) * 100).toFixed(1)).toBe("19.6");
  });

  it("forecasts 14 days of stock use from the demo sales", async () => {
    const stocks = (await listIngredients(biz, "2026-12-13")).map((i) => ({ id: i.id, stock: i.stock }));
    const f = await stockForecast(biz, stocks);

    expect(f.status).toBe("ok");
    if (f.status !== "ok") return;
    expect(f.last_sales_day).toBe("2026-12-12"); // the committed seed ends on 12 Dec 2026
    expect(f.first_day).toBe("2026-12-13"); // the forecast starts the day after
    expect(f.ingredients.size).toBe(stocks.length);
    const used = [...f.ingredients.values()].filter((i) => i.days_left !== null);
    expect(used.length).toBeGreaterThan(0);
    for (const i of used) expect(i.days_left! >= 0 && i.days_left! <= FORECAST_DAYS).toBe(true);
  });

  it("passes the service's refusal on as a 422 with its reason", async () => {
    // 3 days of usage: the service needs 28, so it refuses with a reason in "detail"
    const usage = ["2026-11-01", "2026-11-02", "2026-11-03"].map((day) => ({ ingredient_id: 1, day, actual_use: 10 }));
    const sales = usage.map((u) => ({ menu_item_id: 1, day: u.day, qty: 2 }));
    const err = await learnRecipes(usage, sales).catch((e) => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err.status).toBe(422);
    const reason = err.details?.reason;
    expect(typeof reason === "string" && reason.length > 0 && reason !== "unknown").toBe(true);
  });

  it("gives the pages 'unavailable' (null) when the service refuses a forecast", async () => {
    const sales = ["2026-11-01", "2026-11-02"].map((day) => ({ menu_item_id: 1, day, qty: 2 }));
    expect(await forecastUse({ sales, recipes: [{ ingredient_id: 1, menu_item_id: 1, qty: 5 }], horizon_days: 14 })).toBeNull();
  });
});
