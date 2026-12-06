import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import * as learn from "../app/api/recipes/learn/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

// The ML service is replaced by a stand-in (a fake fetch), so these tests run
// without it. The real service has its own tests in ml/tests.

let w: World;
let biz: number;
let flour: number;
let salt: number;
let bread: number;
let soup: number;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

function fakeMl(status: number, body: unknown) {
  const spy = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json(body, { status }));
  return spy;
}

async function recipes() {
  const { rows } = await pool.query(
    `SELECT menu_item_id, ingredient_id, manual_qty, learned_qty FROM recipes
      WHERE business_id = $1 ORDER BY menu_item_id, ingredient_id`, [biz]);
  return rows;
}

beforeAll(async () => {
  process.env.ML_SERVICE_URL = "http://ml.test";
  w = await createWorld("learn");
  biz = w.ownerA.businessId;
  const add = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows[0].id as number;
  flour = await add("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'flour', 'g') RETURNING id", [biz]);
  salt = await add("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'salt', 'g') RETURNING id", [biz]);
  bread = await add("INSERT INTO menu_items (business_id, name, price) VALUES ($1, 'Bread', 50) RETURNING id", [biz]);
  soup = await add("INSERT INTO menu_items (business_id, name, price) VALUES ($1, 'Soup', 80) RETURNING id", [biz]);
  await pool.query("INSERT INTO recipes (business_id, menu_item_id, ingredient_id, manual_qty) VALUES ($1, $2, $3, 100)", [biz, bread, flour]);

  // 31 days: Bread sells 10 a day and uses 100 g flour; Salt is only counted for 20 days.
  const upload = await add(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 'h.csv', '2026-10-01', '2026-10-31', 'imported') RETURNING id`, [biz, w.ownerA.id]);
  await pool.query(
    `INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
     SELECT $1, $2, $3, d, 10, 50 FROM generate_series('2026-10-01'::date, '2026-10-31', '1 day') d`, [biz, bread, upload]);
  await pool.query(
    `INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at)
     SELECT $1, 50000 - 1000 * n, ('2026-10-01'::date + n) + time '22:00' AT TIME ZONE 'Asia/Bangkok'
       FROM generate_series(0, 30) n`, [flour]);
  await pool.query(
    `INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at)
     SELECT $1, 5000 - 10 * n, ('2026-10-01'::date + n) + time '22:00' AT TIME ZONE 'Asia/Bangkok'
       FROM generate_series(0, 19) n`, [salt]);
});
beforeEach(() => as(w.ownerA));
afterEach(() => vi.restoreAllMocks());
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("POST /api/recipes/learn", () => {
  it("is for the owner only", async () => {
    as(w.staffA);
    expect((await call(learn.POST, "POST")).status).toBe(403);
    as(null);
    expect((await call(learn.POST, "POST")).status).toBe(401);
  });

  it("sends only ingredients with 28 good days, and saves what passes the 5% cutoff", async () => {
    const ml = fakeMl(200, {
      recipes: [
        { ingredient_id: flour, menu_item_id: bread, qty: 99.876 }, // all of flour's use: kept
        { ingredient_id: flour, menu_item_id: soup, qty: 0.01 }, // Soup never sold: 0% share, dropped
      ],
      fits: [{ ingredient_id: flour, days_used: 30, rmse: 1.2 }],
    });
    const r = await call(learn.POST, "POST");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ saved: 1, learned: 2, min_share_pct: 5 });
    expect(r.json.skipped_ingredients).toEqual([{ ingredient_id: salt, name: "salt", days: 19 }]);

    const sent = JSON.parse(ml.mock.calls[0][1]!.body as string);
    expect(new Set(sent.usage.map((u: { ingredient_id: number }) => u.ingredient_id))).toEqual(new Set([flour]));
    expect(sent.usage).toHaveLength(30); // 31 counts = 30 days of usage
    expect(sent.usage[0]).toEqual({ ingredient_id: flour, day: "2026-10-02", actual_use: 1000 });

    expect(await recipes()).toEqual([{ menu_item_id: bread, ingredient_id: flour, manual_qty: "100.000", learned_qty: "99.876" }]);
  });

  it("replaces the previous run completely", async () => {
    await pool.query("INSERT INTO recipes (business_id, menu_item_id, ingredient_id, learned_qty) VALUES ($1, $2, $3, 7)", [biz, soup, flour]);
    fakeMl(200, { recipes: [], fits: [] });
    await call(learn.POST, "POST");
    // the learned-only row is gone; the owner's row stays, with its learned value cleared
    expect(await recipes()).toEqual([{ menu_item_id: bread, ingredient_id: flour, manual_qty: "100.000", learned_qty: null }]);
  });

  it("changes nothing when the ML service is down or refuses the data", async () => {
    fakeMl(200, { recipes: [{ ingredient_id: flour, menu_item_id: bread, qty: 98 }], fits: [] });
    await call(learn.POST, "POST");
    const before = await recipes();

    vi.restoreAllMocks();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await call(learn.POST, "POST")).status).toBe(503);

    vi.restoreAllMocks();
    fakeMl(422, { detail: "1 day(s) missing" });
    const refused = await call(learn.POST, "POST");
    expect(refused.status).toBe(422);
    expect(refused.json.details).toEqual({ reason: "1 day(s) missing" });

    expect(await recipes()).toEqual(before);
  });

  it("says when there is not enough history yet", async () => {
    as(w.ownerB); // business B has no counts or sales
    const ml = vi.spyOn(globalThis, "fetch");
    const r = await call(learn.POST, "POST");
    expect(r.status).toBe(422);
    expect(r.json.error).toContain("28 days");
    expect(ml).not.toHaveBeenCalled();
  });
});
