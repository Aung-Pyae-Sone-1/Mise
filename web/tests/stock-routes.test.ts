import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { currentBusinessDay } from "../lib/queries/business";
import { surplusLimit } from "../lib/queries/stock";
import * as counts from "../app/api/ingredients/[id]/counts/route";
import * as adjustments from "../app/api/ingredients/[id]/adjustments/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
let biz: number;
let today: string;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

beforeAll(async () => {
  w = await createWorld("stock");
  biz = w.ownerA.businessId;
  today = await currentBusinessDay(biz);
});
beforeEach(() => as(w.staffA));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

// --- small helpers -----------------------------------------------------------

async function ingredient(unit: "g" | "ml" | "pcs" = "g") {
  const { rows } = await pool.query(
    "INSERT INTO ingredients (business_id, name, unit, cost_per_unit) VALUES ($1, $2, $3, 0.5) RETURNING id",
    [biz, `Thing ${Math.random()}`, unit],
  );
  return rows[0].id as number;
}

// A delivery received `daysAgo` days before today, expiring `expiresIn` days from today (null = never).
async function batch(ing: number, qty: number, daysAgo: number, expiresIn: number | null) {
  const { rows } = await pool.query(
    `INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, expires_at)
     VALUES ($1, $2, $2, $3::date - $4::int, $3::date + $5::int) RETURNING id`,
    [ing, qty, today, daysAgo, expiresIn],
  );
  return rows[0].id as number;
}

async function remaining(ing: number) {
  const { rows } = await pool.query(
    "SELECT qty_remaining, source FROM ingredient_batches WHERE ingredient_id = $1 ORDER BY id", [ing]);
  return rows.map((r) => `${r.qty_remaining}${r.source === "correction" ? " (correction)" : ""}`);
}

async function adjustmentsOf(ing: number) {
  const { rows } = await pool.query(
    "SELECT qty_change, reason, adjusted_on FROM stock_adjustments WHERE ingredient_id = $1 ORDER BY id", [ing]);
  return rows;
}

const count = (ing: number, qty: number | string) => call(counts.POST, "POST", { id: String(ing) }, { counted_qty: qty });

// --- stock counts --------------------------------------------------------------

describe("a stock count lower than the records", () => {
  it("takes the difference from the batch that expires first", async () => {
    const ing = await ingredient();
    await batch(ing, 100, 2, 10); // expires later
    await batch(ing, 50, 1, 3); // expires first
    const r = await count(ing, 120);
    expect(r.status).toBe(201);
    expect(r.json.count).toMatchObject({ recorded_before: "150.000", correction: "-30.000" });
    expect(await remaining(ing)).toEqual(["100.000", "20.000"]);
    expect(await adjustmentsOf(ing)).toEqual([{ qty_change: "-30.000", reason: "correction", adjusted_on: today }]);
  });

  it("empties one batch and continues into the next", async () => {
    const ing = await ingredient();
    await batch(ing, 40, 3, 2);
    await batch(ing, 60, 2, 5);
    await batch(ing, 80, 1, null); // never expires: used last
    await count(ing, 90);
    expect(await remaining(ing)).toEqual(["0.000", "10.000", "80.000"]);
  });

  it("can count an empty shelf", async () => {
    const ing = await ingredient();
    await batch(ing, 40, 1, 5);
    expect((await count(ing, 0)).status).toBe(201);
    expect(await remaining(ing)).toEqual(["0.000"]);
  });
});

describe("a stock count equal to the records", () => {
  it("saves the count and makes no correction", async () => {
    const ing = await ingredient();
    await batch(ing, 100, 1, 5);
    const r = await count(ing, "100.000");
    expect(r.json.count.correction).toBe("0");
    expect(await adjustmentsOf(ing)).toEqual([]);
    const { rowCount } = await pool.query("SELECT 1 FROM stock_counts WHERE ingredient_id = $1", [ing]);
    expect(rowCount).toBe(1);
  });
});

describe("a stock count higher than the records", () => {
  it("accepts a small surplus as a correction batch without an expiry date", async () => {
    const ing = await ingredient();
    await batch(ing, 1000, 1, 5);
    const r = await count(ing, 1040); // limit for 1000 g: max(50, 5%) = 50
    expect(r.json.count.correction).toBe("40.000");
    expect(await remaining(ing)).toEqual(["1000.000", "40.000 (correction)"]);
    const { rows } = await pool.query(
      "SELECT expires_at, received_at, unit_cost FROM ingredient_batches WHERE ingredient_id = $1 AND source = 'correction'", [ing]);
    expect(rows[0]).toEqual({ expires_at: null, received_at: today, unit_cost: "0.5000" });
  });

  it("refuses a large surplus and saves nothing at all", async () => {
    const ing = await ingredient();
    await batch(ing, 1000, 1, 5);
    const r = await count(ing, 1051);
    expect(r.status).toBe(409);
    expect(r.json.details).toHaveProperty("counted_qty");
    expect(await remaining(ing)).toEqual(["1000.000"]);
    expect(await adjustmentsOf(ing)).toEqual([]);
    const { rowCount } = await pool.query("SELECT 1 FROM stock_counts WHERE ingredient_id = $1", [ing]);
    expect(rowCount).toBe(0);
  });

  it("uses 5% when that is larger, and 2 for pieces", async () => {
    expect(surplusLimit("g", 10000)).toBe(500);
    expect(surplusLimit("ml", 100)).toBe(50);
    expect(surplusLimit("pcs", 10)).toBe(2);
    const eggs = await ingredient("pcs");
    await batch(eggs, 10, 1, 5);
    expect((await count(eggs, 13)).status).toBe(409);
    expect((await count(eggs, 12)).status).toBe(201);
  });
});

describe("expired stock", () => {
  it("is written off as a discard before the count is compared", async () => {
    const ing = await ingredient();
    await batch(ing, 30, 5, -1); // expired yesterday
    await batch(ing, 100, 1, 5);
    const r = await count(ing, 100);
    expect(r.json.count).toMatchObject({ recorded_before: "100.000", correction: "0" });
    expect(await remaining(ing)).toEqual(["0.000", "100.000"]);
    expect(await adjustmentsOf(ing)).toEqual([{ qty_change: "-30.000", reason: "discard", adjusted_on: today }]);
  });

  it("is still usable on its expiry date", async () => {
    const ing = await ingredient();
    await batch(ing, 30, 5, 0); // expires today
    await count(ing, 30);
    expect(await adjustmentsOf(ing)).toEqual([]);
  });

  it("is dated after the last count, so older counts that included it stay right", async () => {
    const ing = await ingredient();
    await batch(ing, 30, 9, -5); // expired 5 days ago, but counts kept including it (old data)
    await pool.query(
      `INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at)
       VALUES ($1, 30, business_day_start($2, $3::date - 2) + interval '22 hours')`, [ing, biz, today]);
    await count(ing, 0);
    const { rows } = await pool.query("SELECT ($1::date - 1) AS d", [today]);
    expect((await adjustmentsOf(ing))[0]).toEqual({ qty_change: "-30.000", reason: "discard", adjusted_on: rows[0].d });
  });
});

// --- discard and loss ----------------------------------------------------------

describe("discard and loss", () => {
  it("takes the amount first-expired-first-out and records the reason", async () => {
    const ing = await ingredient();
    await batch(ing, 100, 2, 10);
    await batch(ing, 50, 1, 3);
    const r = await call(adjustments.POST, "POST", { id: String(ing) }, { reason: "loss", qty: 70, note: "fridge failed" });
    expect(r.status).toBe(201);
    expect(r.json.adjustment).toMatchObject({ qty_change: "-70.000", reason: "loss", note: "fridge failed", adjusted_on: today });
    expect(await remaining(ing)).toEqual(["80.000", "0.000"]);
  });

  it("refuses more than the stock on record, and changes nothing", async () => {
    const ing = await ingredient();
    await batch(ing, 50, 1, 3);
    const r = await call(adjustments.POST, "POST", { id: String(ing) }, { reason: "discard", qty: 51 });
    expect(r.status).toBe(409);
    expect(await remaining(ing)).toEqual(["50.000"]);
    expect(await adjustmentsOf(ing)).toEqual([]);
  });

  it("refuses a 'correction', a zero amount and unknown fields", async () => {
    const ing = await ingredient();
    const post = (body: unknown) => call(adjustments.POST, "POST", { id: String(ing) }, body);
    expect((await post({ reason: "correction", qty: 5 })).status).toBe(400);
    expect((await post({ reason: "discard", qty: 0 })).status).toBe(400);
    expect((await post({ reason: "discard", qty: 5, adjusted_on: "2020-01-01" })).status).toBe(400);
  });
});

// --- who may do it ---------------------------------------------------------------

describe("access", () => {
  it("refuses someone not logged in, and hides other businesses and switched-off ingredients", async () => {
    const ing = await ingredient();
    as(null);
    expect((await count(ing, 1)).status).toBe(401);
    as(w.ownerA);
    expect((await count(w.ingredientB, 1)).status).toBe(404);
    expect((await call(adjustments.POST, "POST", { id: String(w.ingredientB) }, { reason: "loss", qty: 1 })).status).toBe(404);
    expect((await call(counts.GET, "GET", { id: String(w.ingredientB) })).status).toBe(404);
    await pool.query("UPDATE ingredients SET active = false WHERE id = $1", [ing]);
    expect((await count(ing, 1)).status).toBe(404);
  });

  it("lets both owner and staff count and see the history", async () => {
    const ing = await ingredient();
    await batch(ing, 10, 1, 5);
    as(w.ownerA);
    expect((await count(ing, 10)).status).toBe(201);
    as(w.staffA);
    expect((await count(ing, 9)).status).toBe(201);
    const h = await call(counts.GET, "GET", { id: String(ing) });
    expect(h.json.counts.map((c: { counted_qty: string }) => c.counted_qty)).toEqual(["9.000", "10.000"]);
    expect(h.json.counts[0].business_day).toBe(today);
    const a = await call(adjustments.GET, "GET", { id: String(ing) });
    expect(a.json.adjustments).toHaveLength(1);
  });
});

describe("two counts at the same moment", () => {
  it("take turns, so the batches always end up matching one of the counts", async () => {
    const ing = await ingredient();
    await batch(ing, 500, 1, 5);
    const [a, b] = await Promise.all([count(ing, 400), count(ing, 300)]);
    expect([a.status, b.status]).toEqual([201, 201]);
    const { rows } = await pool.query(
      `SELECT (SELECT sum(qty_remaining) FROM ingredient_batches WHERE ingredient_id = $1) AS stock,
              (SELECT counted_qty FROM stock_counts WHERE ingredient_id = $1 ORDER BY id DESC LIMIT 1) AS last_count,
              (SELECT sum(qty_change) FROM stock_adjustments WHERE ingredient_id = $1) AS corrections`, [ing]);
    expect(rows[0].stock).toBe(rows[0].last_count);
    expect(Number(rows[0].corrections)).toBe(Number(rows[0].last_count) - 500);
  });
});
