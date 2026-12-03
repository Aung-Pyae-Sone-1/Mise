import { describe, expect, it } from "vitest";
import { applyCutoff, MIN_SHARE } from "../lib/learning";

// One ingredient (1), used 100 per day over 2 days. Dish 10 sells 4 a day, dish 20 sells 10 a day.
const usage = [
  { ingredient_id: 1, day: "2026-11-01", actual_use: 100 },
  { ingredient_id: 1, day: "2026-11-02", actual_use: 100 },
];
const sales = [
  { menu_item_id: 10, day: "2026-11-01", qty: 4 },
  { menu_item_id: 10, day: "2026-11-02", qty: 4 },
  { menu_item_id: 20, day: "2026-11-01", qty: 10 },
  { menu_item_id: 20, day: "2026-11-02", qty: 10 },
  { menu_item_id: 20, day: "2026-10-01", qty: 999 }, // a day the ingredient was not learned from
];

describe("applyCutoff", () => {
  it("keeps a dish that explains enough of the ingredient's use", () => {
    // dish 10: 20 per serving x 8 sold = 160 of 200 used = 80%
    const kept = applyCutoff([{ ingredient_id: 1, menu_item_id: 10, qty: 20 }], usage, sales);
    expect(kept).toHaveLength(1);
    expect(kept[0].share).toBeCloseTo(0.8);
  });

  it("drops noise: a tiny amount in a dish", () => {
    // dish 20: 0.3 x 20 sold = 6 of 200 = 3%, below 5%
    expect(applyCutoff([{ ingredient_id: 1, menu_item_id: 20, qty: 0.3 }], usage, sales)).toEqual([]);
  });

  it("counts only the days the ingredient was learned from", () => {
    // with the 999 sold on 2026-10-01 counted, 0.3 would look like 150%
    expect(applyCutoff([{ ingredient_id: 1, menu_item_id: 20, qty: 0.3 }], usage, sales, 0)[0].share).toBeCloseTo(0.03);
  });

  it("keeps exactly at the cutoff, and uses 5%", () => {
    expect(MIN_SHARE).toBe(0.05);
    // 0.5 x 20 = 10 of 200 = exactly 5%
    expect(applyCutoff([{ ingredient_id: 1, menu_item_id: 20, qty: 0.5 }], usage, sales)).toHaveLength(1);
  });

  it("drops everything for an ingredient that was never used", () => {
    const none = [{ ingredient_id: 2, day: "2026-11-01", actual_use: 0 }];
    expect(applyCutoff([{ ingredient_id: 2, menu_item_id: 10, qty: 5 }], none, sales)).toEqual([]);
  });
});
