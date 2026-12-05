import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// GET /api/expiring: the 7-day expiry list.
const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { currentBusinessDay } from "../lib/queries/business";
import * as expiring from "../app/api/expiring/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
let today: string;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

async function ingredient(businessId: number, name: string, active = true): Promise<number> {
  const { rows } = await pool.query(
    "INSERT INTO ingredients (business_id, name, unit, active) VALUES ($1, $2, 'g', $3) RETURNING id",
    [businessId, name, active],
  );
  return rows[0].id;
}

// A delivery received 10 days ago that expires `inDays` days from today (null = never).
async function batch(ingredientId: number, inDays: number | null, remaining = "500", received = "500") {
  await pool.query(
    `INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, expires_at)
     VALUES ($1, $3, $4, $2::date - 10, $2::date + $5::int)`,
    [ingredientId, today, received, remaining, inDays],
  );
}

beforeAll(async () => {
  w = await createWorld("expiring");
  today = await currentBusinessDay(w.ownerA.businessId);
  const a = w.ownerA.businessId;

  const cream = await ingredient(a, "Cream");
  await batch(cream, -1); // expired yesterday: gone, not listed
  await batch(cream, 0); // expires today: still usable, listed with 0 days
  await batch(cream, 8); // more than a week away: not listed
  const basil = await ingredient(a, "Basil");
  await batch(basil, 2, "120.5");
  await batch(basil, 7); // exactly a week: listed
  await batch(basil, 1, "0", "300"); // used up: not listed
  await batch(basil, null); // no expiry date: not listed
  const apples = await ingredient(a, "Apples");
  await batch(apples, 2); // same day as basil: sorted by name
  const old = await ingredient(a, "Old item", false);
  await batch(old, 1); // ingredient switched off: not listed

  await batch(w.ingredientB, 1); // another business: never listed for A
});
beforeEach(() => as(null));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("GET /api/expiring", () => {
  it("refuses a visitor who is not logged in", async () => {
    expect((await call(expiring.GET, "GET")).status).toBe(401);
  });

  it("lists batches expiring from today up to 7 days ahead, first to expire first", async () => {
    as(w.staffA);
    const r = await call(expiring.GET, "GET");
    expect(r.status).toBe(200);
    expect(r.json.business_day).toBe(today);
    expect(r.json.batches.map((b: { name: string; days_left: number }) => [b.name, b.days_left])).toEqual([
      ["Cream", 0],
      ["Apples", 2],
      ["Basil", 2],
      ["Basil", 7],
    ]);
  });

  it("keeps quantities as exact text and gives the expiry date", async () => {
    as(w.ownerA);
    const basil = (await call(expiring.GET, "GET")).json.batches.find(
      (b: { name: string; days_left: number }) => b.name === "Basil" && b.days_left === 2,
    );
    expect(basil).toMatchObject({ unit: "g", qty_remaining: "120.500" });
    expect(basil.expires_at).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("shows each business only its own batches", async () => {
    as(w.ownerB);
    const r = await call(expiring.GET, "GET");
    expect(r.json.batches.map((b: { ingredient_id: number }) => b.ingredient_id)).toEqual([w.ingredientB]);
  });
});
