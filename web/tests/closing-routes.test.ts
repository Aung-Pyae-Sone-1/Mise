import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { currentBusinessDay, getClosingStatus } from "../lib/queries/business";
import * as hours from "../app/api/settings/hours/route";
import * as closing from "../app/api/closing-status/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
let biz: number;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};
const at = (s: string) => new Date(s); // always written with +07:00, Bangkok time
const setHours = (opens: string, closes: string, minutes: number) =>
  pool.query("UPDATE businesses SET opens_at = $2, closes_at = $3, closing_window_minutes = $4 WHERE id = $1",
    [biz, opens, closes, minutes]);

beforeAll(async () => {
  w = await createWorld("close");
  biz = w.ownerA.businessId;
});
beforeEach(() => as(null));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("business day (the SQL rule)", () => {
  it("close 22:00 with a window to 23:00: the day ends at midnight", async () => {
    await setHours("11:00", "22:00", 60);
    expect(await currentBusinessDay(biz, at("2026-12-04T08:00:00+07:00"))).toBe("2026-12-04"); // morning delivery
    expect(await currentBusinessDay(biz, at("2026-12-04T23:30:00+07:00"))).toBe("2026-12-04"); // late count
    expect(await currentBusinessDay(biz, at("2026-12-05T00:00:00+07:00"))).toBe("2026-12-05");
  });

  it("close 01:00 (after midnight) with a window to 02:00: the night stays one day", async () => {
    await setHours("17:00", "01:00", 60);
    expect(await currentBusinessDay(biz, at("2026-12-05T01:59:00+07:00"))).toBe("2026-12-04");
    expect(await currentBusinessDay(biz, at("2026-12-05T02:00:00+07:00"))).toBe("2026-12-05");
  });

  it("close 23:30 with a window to 00:30: the day ends at 00:30", async () => {
    await setHours("11:00", "23:30", 60);
    expect(await currentBusinessDay(biz, at("2026-12-05T00:29:00+07:00"))).toBe("2026-12-04");
    expect(await currentBusinessDay(biz, at("2026-12-05T00:30:00+07:00"))).toBe("2026-12-05");
  });
});

describe("opening hours settings", () => {
  it("lets everyone read them, but only the owner change them", async () => {
    as(w.staffA);
    expect((await call(hours.GET, "GET")).status).toBe(200);
    expect((await call(hours.PUT, "PUT", {}, { opens_at: "10:00", closes_at: "21:00", closing_window_minutes: 60 })).status).toBe(403);
    as(null);
    expect((await call(hours.GET, "GET")).status).toBe(401);
  });

  it("saves new hours for the owner", async () => {
    as(w.ownerA);
    const r = await call(hours.PUT, "PUT", {}, { opens_at: "17:00", closes_at: "01:00", closing_window_minutes: 45 });
    expect(r.status).toBe(200);
    expect(r.json.hours).toEqual({ opens_at: "17:00", closes_at: "01:00", closing_window_minutes: 45 });
  });

  it("refuses impossible hours with a clear message", async () => {
    as(w.ownerA);
    const put = (body: unknown) => call(hours.PUT, "PUT", {}, body);
    expect((await put({ opens_at: "25:00", closes_at: "22:00", closing_window_minutes: 60 })).json.details).toHaveProperty("opens_at");
    expect((await put({ opens_at: "11:00", closes_at: "11:00", closing_window_minutes: 60 })).json.details).toHaveProperty("closes_at");
    expect((await put({ opens_at: "11:00", closes_at: "10:30", closing_window_minutes: 60 })).json.details).toHaveProperty("closing_window_minutes");
    expect((await put({ opens_at: "11:00", closes_at: "22:00", closing_window_minutes: 5 })).status).toBe(400);
    expect((await put({ opens_at: "11:00", closes_at: "22:00" })).status).toBe(400);
  });
});

describe("closing status", () => {
  let first: number;
  let second: number;

  beforeAll(async () => {
    await setHours("11:00", "22:00", 60);
    const add = async (name: string, active = true) =>
      (await pool.query("INSERT INTO ingredients (business_id, name, unit, active) VALUES ($1, $2, 'g', $3) RETURNING id",
        [biz, name, active])).rows[0].id as number;
    first = await add("Flour");
    second = await add("Basil");
    await add("Old thing", false); // switched off: never needs counting
  });

  const count = (ingredient: number, when: string) =>
    pool.query("INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at) VALUES ($1, 10, $2)", [ingredient, when]);

  it("is 'before' in the afternoon, with nothing done", async () => {
    const s = await getClosingStatus(biz, at("2026-12-04T21:00:00+07:00"));
    expect(s).toMatchObject({ business_day: "2026-12-04", state: "before", sales_uploaded: false,
      ingredients_counted: 0, ingredients_total: 2, done: false });
    expect(s.window_starts_at.toISOString()).toBe("2026-12-04T15:00:00.000Z"); // 22:00 Bangkok
    expect(s.window_ends_at.toISOString()).toBe("2026-12-04T16:00:00.000Z"); // 23:00 Bangkok
  });

  it("is 'open' during the window and tracks each job", async () => {
    await count(first, "2026-12-04T22:10:00+07:00");
    await count(first, "2026-12-04T22:12:00+07:00"); // counted twice: still one ingredient
    await count(second, "2026-12-03T22:10:00+07:00"); // yesterday's count does not count today
    let s = await getClosingStatus(biz, at("2026-12-04T22:30:00+07:00"));
    expect(s).toMatchObject({ state: "open", ingredients_counted: 1, sales_uploaded: false, done: false });

    await pool.query(
      `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
       VALUES ($1, $2, 'today.csv', '2026-12-04', '2026-12-04', 'imported')`, [biz, w.staffA.id]);
    await count(second, "2026-12-04T23:20:00+07:00"); // late, after the window: still today
    s = await getClosingStatus(biz, at("2026-12-04T23:30:00+07:00"));
    expect(s).toMatchObject({ state: "after", sales_uploaded: true, ingredients_counted: 2, done: true });
  });

  it("starts fresh on the next business day", async () => {
    const s = await getClosingStatus(biz, at("2026-12-05T09:00:00+07:00"));
    expect(s).toMatchObject({ business_day: "2026-12-05", state: "before", ingredients_counted: 0, sales_uploaded: false });
  });

  it("puts a window that starts after midnight on the next calendar date", async () => {
    await setHours("17:00", "01:00", 60);
    const s = await getClosingStatus(biz, at("2026-12-05T01:15:00+07:00"));
    expect(s.business_day).toBe("2026-12-04");
    expect(s.state).toBe("open");
    expect(s.window_starts_at.toISOString()).toBe("2026-12-04T18:00:00.000Z"); // 01:00 on 5 Dec, Bangkok
    await setHours("11:00", "22:00", 60);
  });

  it("is served to staff, and refused to someone not logged in", async () => {
    as(w.staffA);
    expect((await call(closing.GET, "GET")).json.status).toHaveProperty("state");
    as(null);
    expect((await call(closing.GET, "GET")).status).toBe(401);
  });
});
