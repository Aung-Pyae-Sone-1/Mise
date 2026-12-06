import { afterAll, beforeAll, describe, expect, it } from "vitest";

// What the count list on the closing page reads: the newest count of each
// ingredient during the business day, and nothing from other days or businesses.
import { pool } from "../lib/db";
import { currentBusinessDay, getClosingStatus } from "../lib/queries/business";
import { listCountsOnDay } from "../lib/queries/stock";
import { createWorld, type World } from "./helpers/world";

let w: World;
let today: string;
let flour: number;
let salt: number;

beforeAll(async () => {
  w = await createWorld("closingpage");
  const a = w.ownerA.businessId;
  today = await currentBusinessDay(a);
  const ing = async (name: string) =>
    (await pool.query("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, $2, 'g') RETURNING id", [a, name])).rows[0].id as number;
  flour = await ing("flour");
  salt = await ing("salt");
  const sugar = await ing("sugar");
  await ing("rice"); // never counted

  // counted_at as a moment relative to the start of today's business day
  const count = (ingredientId: number, qty: string, sql: string, params: unknown[] = []) =>
    pool.query(
      `INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at, counted_by) VALUES ($1, $2, ${sql}, $3)`,
      [ingredientId, qty, w.staffA.id, ...params],
    );
  await count(flour, "900", "business_day_start($4, $5::date) - interval '1 hour'", [a, today]); // yesterday
  await count(flour, "800", "business_day_start($4, $5::date) + interval '1 hour'", [a, today]); // today, older
  await count(flour, "750", "business_day_start($4, $5::date) + interval '2 hours'", [a, today]); // today, newest
  await count(salt, "0", "business_day_start($4, $5::date) + interval '1 hour'", [a, today]); // an empty shelf counts
  await count(sugar, "300", "business_day_start($4, $5::date) - interval '1 minute'", [a, today]); // only yesterday
  await count(w.ingredientB, "5", "now()"); // another business
});
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("counts on the business day", () => {
  it("gives the newest count of each ingredient counted today, and only those", async () => {
    const rows = await listCountsOnDay(w.ownerA.businessId, today);
    expect(rows.map((r) => [r.ingredient_id, r.counted_qty]).sort()).toEqual(
      [
        [flour, "750.000"],
        [salt, "0.000"],
      ].sort(),
    );
    expect(rows.every((r) => r.counted_by?.startsWith("staff_a_"))).toBe(true);
  });

  it("agrees with the checklist count (both use the same day boundaries)", async () => {
    const status = await getClosingStatus(w.ownerA.businessId);
    expect(status.business_day).toBe(today);
    expect(status.ingredients_counted).toBe((await listCountsOnDay(w.ownerA.businessId, today)).length);
  });

  it("never shows another business's counts", async () => {
    expect(await listCountsOnDay(w.ownerB.businessId, today)).toHaveLength(1);
    expect((await listCountsOnDay(w.ownerB.businessId, today))[0].ingredient_id).toBe(w.ingredientB);
    const rowsA = await listCountsOnDay(w.ownerA.businessId, today);
    expect(rowsA.some((r) => r.ingredient_id === w.ingredientB)).toBe(false);
  });
});
