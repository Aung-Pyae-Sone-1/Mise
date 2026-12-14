import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import * as sample from "../app/api/uploads/sample/route";
import { parseCsv, toCsvLine } from "../lib/csv";
import { currentBusinessDay } from "../lib/queries/business";
import { prepareUpload } from "../lib/queries/uploads";
import { createWorld, removeBusinesses, type TestUser, type World } from "./helpers/world";

// GET /api/uploads/sample: a sales file for today, copied from the same weekday one
// week earlier (or else the newest earlier day with sales). "Today" is the real
// business day, so every date here is worked out from it.

let w: World;
let a: number;
let today: string;
let other: number; // a business that sold only 3 days ago (nothing a week ago)
let otherOwner: TestUser;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};
const daysBefore = async (n: number) =>
  (await pool.query("SELECT ($1::date - $2::int)::text AS d", [today, n])).rows[0].d as string;

async function download() {
  const res = await sample.GET(new Request("http://test.local/api/uploads/sample"), { params: Promise.resolve({}) });
  return { status: res.status, headers: res.headers, text: await res.text() };
}

async function addSales(business: number, owner: number, rows: [number, string, number][]) {
  const days = rows.map((r) => r[1]).sort();
  const upload = (await pool.query(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, 't.csv', $3, $4, 'imported') RETURNING id`, [business, owner, days[0], days.at(-1)])).rows[0].id;
  for (const [dish, day, qty] of rows) {
    await pool.query("INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, $4, $5, 100)",
      [business, dish, upload, day, qty]);
  }
}

beforeAll(async () => {
  w = await createWorld("sample");
  a = w.ownerA.businessId;
  today = await currentBusinessDay(a);
  const dish = async (business: number, name: string, active = true) =>
    (await pool.query("INSERT INTO menu_items (business_id, name, price, active) VALUES ($1, $2, 100, $3) RETURNING id",
      [business, name, active])).rows[0].id as number;
  const soup = await dish(a, "Soup");
  const wine = await dish(a, "House Red, glass"); // a comma: must be quoted in the file
  const gone = await dish(a, "Gone", false); // off the menu now
  await dish(a, "Cake"); // on the menu, sold nothing that day: not in the file
  await addSales(a, w.ownerA.id, [
    [soup, await daysBefore(7), 3], [soup, await daysBefore(7), 2], // two rows of one dish: added up
    [wine, await daysBefore(7), 4],
    [gone, await daysBefore(7), 9],
    [soup, await daysBefore(1), 50], // a newer day, but not the same weekday
  ]);
  await addSales(w.ownerB.businessId, w.ownerB.id, [[w.menuItemB, await daysBefore(7), 7]]);

  other = (await pool.query("INSERT INTO businesses (name) VALUES ($1) RETURNING id", [`Sample other ${Date.now()}`])).rows[0].id;
  otherOwner = {
    id: (await pool.query(
      `INSERT INTO users (business_id, name, username, email, password_hash, role)
       VALUES ($1, 'o', $2, $2 || '@test.invalid', 'not-a-hash', 'owner') RETURNING id`, [other, `sample_o_${Date.now()}`])).rows[0].id,
    businessId: other,
  };
  const tea = await dish(other, "Tea");
  await addSales(other, otherOwner.id, [[tea, await daysBefore(3), 6], [tea, await daysBefore(9), 1]]);
});

afterAll(async () => {
  await removeBusinesses([other]);
  await w.cleanup();
  await pool.end();
});

describe("GET /api/uploads/sample", () => {
  it("is today's sales file, copied from the same weekday one week earlier", async () => {
    as(w.ownerA);
    const res = await download();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(res.headers.get("content-disposition")).toBe(`attachment; filename="sales_${today}.csv"`);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.text).toBe(
      "date,item_name,quantity\n" +
      `${today},Soup,5\n` + // 3 + 2
      `${today},"House Red, glass",4\n`, // "Gone" is off the menu; Cake sold nothing; B's sales never appear
    );
  });

  it("passes the upload's own checks as it is (no errors, every name matches the menu)", async () => {
    as(w.ownerA);
    const { text } = await download();
    const prepared = await prepareUpload(a, text, {});
    expect(prepared.ok).toBe(true);
    expect(prepared.preview).toMatchObject({ rows: 2, total_quantity: 9, period_start: today, period_end: today });
  });

  it("uses the newest earlier day when the same weekday a week ago had no sales", async () => {
    as(otherOwner);
    expect((await download()).text).toBe(`date,item_name,quantity\n${today},Tea,6\n`);
  });

  it("is open to staff too (staff upload the sales)", async () => {
    as(w.staffA);
    expect((await download()).status).toBe(200);
  });

  it("answers 404 when there are no earlier sales to copy", async () => {
    as(w.ownerB); // business B sold only a week ago...
    await pool.query("DELETE FROM uploads WHERE business_id = $1", [w.ownerB.businessId]); // ...and now never
    const res = await download();
    expect(res.status).toBe(404);
    expect(JSON.parse(res.text).error).toMatch(/no earlier sales/);
  });

  it("answers 401 when not logged in", async () => {
    as(null);
    expect((await download()).status).toBe(401);
  });
});

describe("toCsvLine", () => {
  it("quotes only what needs it, and the reader reads it back the same", () => {
    const fields = ["plain", 'Chef "Toni" pasta', "House Red, glass", "two\nlines", 12];
    const line = toCsvLine(fields);
    expect(line).toBe('plain,"Chef ""Toni"" pasta","House Red, glass","two\nlines",12');
    expect(parseCsv(line)).toEqual([fields.map(String)]);
  });

  it("keeps a name that looks like a formula as plain text", () => {
    expect(toCsvLine(["=HYPERLINK(\"x\")", "+1", "-2", "@sum", "Soup"])).toBe(`"'=HYPERLINK(""x"")",'+1,'-2,'@sum,Soup`);
    expect(toCsvLine([-2])).toBe("-2"); // a number is a number, not typed text
  });
});
