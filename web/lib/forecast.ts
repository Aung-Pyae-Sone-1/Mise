import { forecastUse } from "@/lib/ml";
import { forecastRecipes, latestSalesRun, MIN_HISTORY_DAYS, salesInRun } from "@/lib/queries/forecast";

// Days of stock left (plan, section 2: Forecast and "will run out").
// 1. Send the latest unbroken run of sales and the real recipes to the ML service.
// 2. It forecasts each ingredient's use for the next 14 days (same-weekday
//    average x holiday factor), starting the day after the last uploaded sales day.
// 3. Walk through those days, adding up the use: how many WHOLE days does the
//    current stock cover? Day by day, because a Saturday or a holiday uses more
//    than a Tuesday; one average day would hide that.

export const FORECAST_DAYS = 14;

// Amounts as whole thousandths of a g, ml or piece: exact, never JavaScript
// decimals (0.1 + 0.2 is 0.30000000000000004 in JavaScript).
function stockThousandths(stock: string): number {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(stock.trim());
  if (!match) throw new Error(`Not a stock amount: ${stock}`);
  return Number(match[1]) * 1000 + Number((match[2] ?? "").slice(0, 3).padEnd(3, "0"));
}
const useThousandths = (qty: number) => Math.round(qty * 1000); // the service rounds to 3 decimals

// How many whole days the stock covers, given the forecast use of each day.
// 0: it does not last through the first day. dailyUse.length: it lasts the
// whole forecast (shown as "14+ days"). null: no forecast use at all (no dish
// uses this ingredient), so there is nothing to count.
export function daysOfStock(stock: string, dailyUse: number[]): number | null {
  const use = dailyUse.map(useThousandths);
  if (use.every((u) => u === 0)) return null;
  const have = stockThousandths(stock);
  let used = 0;
  for (let day = 0; day < use.length; day++) {
    used += use[day];
    if (used > have) return day;
  }
  return use.length;
}

// Thousandths back to a stock text: 8420500 -> "8420.500".
function asAmount(thousandths: number): string {
  return `${Math.floor(thousandths / 1000)}.${String(thousandths % 1000).padStart(3, "0")}`;
}

export type IngredientForecast = {
  days_left: number | null; // see daysOfStock()
  week_use: string; // forecast use in the next 7 days, as a stock amount ("8420.500")
};

export type StockForecast =
  | { status: "ok"; last_sales_day: string; first_day: string; ingredients: Map<number, IngredientForecast> }
  | { status: "no_sales" }
  | { status: "not_enough_history"; days: number }
  | { status: "no_recipes" }
  | { status: "unavailable" }; // the ML service is off or refused the data

// The forecast for every given ingredient (with its current stock).
// Pages call this; it never throws because of the ML service.
export async function stockForecast(
  businessId: number,
  stocks: { id: number; stock: string }[],
): Promise<StockForecast> {
  const run = await latestSalesRun(businessId);
  if (!run) return { status: "no_sales" };
  if (run.days < MIN_HISTORY_DAYS) return { status: "not_enough_history", days: run.days };
  const [sales, recipes] = await Promise.all([salesInRun(businessId, run), forecastRecipes(businessId)]);
  if (recipes.length === 0) return { status: "no_recipes" };

  const result = await forecastUse({
    sales,
    // NUMERIC text -> number for the JSON the service reads (it works in floats)
    recipes: recipes.map((r) => ({ ingredient_id: r.ingredient_id, menu_item_id: r.menu_item_id, qty: Number(r.qty) })),
    horizon_days: FORECAST_DAYS,
  });
  if (!result || result.days.length !== FORECAST_DAYS) return { status: "unavailable" };

  const dailyUseOf = (ingredientId: number) =>
    result.days.map((d) => d.ingredients.find((i) => i.ingredient_id === ingredientId)?.qty ?? 0);
  const ingredients = new Map<number, IngredientForecast>();
  for (const { id, stock } of stocks) {
    const daily = dailyUseOf(id);
    ingredients.set(id, {
      days_left: daysOfStock(stock, daily),
      week_use: asAmount(daily.slice(0, 7).map(useThousandths).reduce((a, b) => a + b, 0)),
    });
  }
  return { status: "ok", last_sales_day: run.last_day, first_day: result.days[0].day, ingredients };
}

// One sentence for the pages: where the forecast comes from, or why there is none.
export function forecastNote(f: StockForecast, formatDay: (day: string) => string): string {
  switch (f.status) {
    case "ok":
      return `Forecast from sales up to ${formatDay(f.last_sales_day)}, with the stock on record now.`;
    case "no_sales":
      return "No sales uploaded yet, so there is no forecast.";
    case "not_enough_history":
      return `Not enough sales history for a forecast yet: ${f.days} of ${MIN_HISTORY_DAYS} days in a row.`;
    case "no_recipes":
      return "No recipes yet, so there is no forecast.";
    case "unavailable":
      return "Forecast unavailable: the forecast service is not reachable right now.";
  }
}
