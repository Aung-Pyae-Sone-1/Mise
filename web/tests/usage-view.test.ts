import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { pool } from "../lib/db";
import { createWorld, type World } from "./helpers/world";

// Checks the SQL view v_daily_usage (migration 015) on a small, hand-made history.
// Hours are the defaults (close 22:00), so a business day is a calendar day here.

let w: World;
let biz: number;
let ing: number;

const at = (day: string, time = "22:00") => `${day} ${time}+07`;
const count = (day: string, qty: number, time?: string) =>
  pool.query("INSERT INTO stock_counts (ingredient_id, counted_qty, counted_at) VALUES ($1, $2, $3)", [ing, qty, at(day, time)]);
const deliver = (day: string, qty: number, source = "delivery") =>
  pool.query(
    `INSERT INTO ingredient_batches (ingredient_id, qty_received, qty_remaining, received_at, source)
     VALUES ($1, $2, $2, $3, $4)`, [ing, qty, day, source]);
const adjust = (day: string, qty: number, reason: string) =>
  pool.query("INSERT INTO stock_adjustments (ingredient_id, qty_change, reason, adjusted_on) VALUES ($1, $2, $3, $4)",
    [ing, qty, reason, day]);

beforeAll(async () => {
  w = await createWorld("usage");
  biz = w.ownerA.businessId;
  ing = (await pool.query("INSERT INTO ingredients (business_id, name, unit) VALUES ($1, 'flour', 'g') RETURNING id", [biz])).rows[0].id;

  await count("2026-11-01", 1000);
  // 2 Nov: delivery of 500, a discard of 50, and a correction (ignored)
  await deliver("2026-11-02", 500);
  await adjust("2026-11-02", -50, "discard");
  await adjust("2026-11-02", -300, "correction");
  await count("2026-11-02", 1100);
  // 3 Nov: a loss of 20, a correction batch (ignored), counted twice (the later one counts)
  await adjust("2026-11-03", -20, "loss");
  await deliver("2026-11-03", 40, "correction");
  await count("2026-11-03", 999, "21:00");
  await count("2026-11-03", 900, "22:30");
  // 4 Nov: no count. 5 Nov: counted, but there is no 4 Nov count to start from.
  await count("2026-11-05", 600);
});

afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

async function usage() {
  const { rows } = await pool.query(
    `SELECT day, start_stock, delivered, removed, end_stock, actual_use
       FROM v_daily_usage WHERE ingredient_id = $1 ORDER BY day`, [ing]);
  return rows;
}

describe("v_daily_usage", () => {
  it("is yesterday's count + deliveries + discards and losses - today's count", async () => {
    const rows = await usage();
    expect(rows[0]).toEqual({
      day: "2026-11-02", start_stock: "1000.000", delivered: "500.000", removed: "-50.000",
      end_stock: "1100.000", actual_use: "350.000", // 1000 + 500 - 50 - 1100
    });
  });

  it("ignores corrections and correction batches, and uses the day's latest count", async () => {
    const rows = await usage();
    expect(rows[1]).toEqual({
      day: "2026-11-03", start_stock: "1100.000", delivered: "0", removed: "-20.000",
      end_stock: "900.000", actual_use: "180.000", // 1100 + 0 - 20 - 900
    });
  });

  it("has no row for a day without yesterday's count", async () => {
    expect((await usage()).map((r) => r.day)).toEqual(["2026-11-02", "2026-11-03"]);
  });

  it("puts a late count after midnight on the right business day", async () => {
    // 01:30 on 5 Nov. With the default hours that is business day 5 Nov,
    // so 4 Nov still has no count:
    await count("2026-11-05", 800, "01:30");
    expect((await usage()).map((r) => r.day)).toEqual(["2026-11-02", "2026-11-03"]);

    // Closing at 01:00 (window until 02:00) makes it business day 4 Nov, the missing
    // count, so 4 Nov and 5 Nov now both have a usage row.
    await pool.query("UPDATE businesses SET opens_at = '17:00', closes_at = '01:00' WHERE id = $1", [biz]);
    expect((await usage()).map((r) => r.day)).toEqual(["2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"]);
    await pool.query("UPDATE businesses SET opens_at = '11:00', closes_at = '22:00' WHERE id = $1", [biz]);
  });
});
