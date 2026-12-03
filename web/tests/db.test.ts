import { afterAll, describe, expect, it } from "vitest";
import { pool } from "../lib/db";

afterAll(() => pool.end());

async function one(sql: string, params: unknown[] = []) {
  const result = await pool.query(sql, params);
  return result.rows[0].v;
}

describe("database connection", () => {
  it("keeps a DATE as plain text", async () => {
    expect(await one("SELECT '2026-11-28'::date AS v")).toBe("2026-11-28");
  });

  it("returns BIGINT as a number", async () => {
    expect(await one("SELECT 42::bigint AS v")).toBe(42);
  });

  it("returns NUMERIC as exact text", async () => {
    expect(await one("SELECT 0.1::numeric(12,3) AS v")).toBe("0.100");
  });

  it("treats a parameter as data, never as SQL", async () => {
    const attack = "x'; DROP TABLE users; --";
    expect(await one("SELECT $1::text AS v", [attack])).toBe(attack);
  });
});
