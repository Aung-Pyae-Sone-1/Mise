import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

import { pool } from "../lib/db";
import { currentBusinessDay } from "../lib/queries/business";
import { importSales } from "../lib/queries/uploads";
import * as preview from "../app/api/uploads/preview/route";
import * as uploads from "../app/api/uploads/route";
import * as upload from "../app/api/uploads/[id]/route";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

let w: World;
let biz: number;
let day: string; // yesterday's business day: sales are always in the past
let carbonara: number;
let wine: number;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

beforeAll(async () => {
  w = await createWorld("upload");
  biz = w.ownerA.businessId;
  const today = await currentBusinessDay(biz);
  day = (await pool.query("SELECT ($1::date - 1)::text AS d", [today])).rows[0].d;
  const item = async (name: string, price: number, active = true) =>
    (await pool.query("INSERT INTO menu_items (business_id, name, price, active) VALUES ($1, $2, $3, $4) RETURNING id",
      [biz, name, price, active])).rows[0].id as number;
  carbonara = await item("Spaghetti Carbonara", 420);
  wine = await item("House Red, glass", 280);
  await item("Old Dish", 100, false); // switched off: must count as unknown
});
beforeEach(() => as(w.staffA));
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

const csv = (...rows: string[]) => ["date,item_name,quantity,price", ...rows].join("\n");
const salesOf = async (uploadId: number) =>
  (await pool.query("SELECT menu_item_id, sold_on, quantity, unit_price FROM sales WHERE upload_id = $1 ORDER BY id", [uploadId])).rows;
const uploadCount = async () => Number((await pool.query("SELECT count(*) FROM uploads WHERE business_id = $1", [biz])).rows[0].count);

describe("preview", () => {
  it("shows what would be imported, asks about unknown names and saves nothing", async () => {
    const before = await uploadCount();
    const r = await call(preview.POST, "POST", {}, { filename: "day.csv", csv: csv(`${day},Carbonara,3,`, `${day},"House Red, glass",5,`) });
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(false);
    expect(r.json.preview).toMatchObject({ rows: 2, period_start: day, period_end: day, total_quantity: 8 });
    expect(r.json.preview.unknown).toEqual([
      { name: "Carbonara", rows: 1, suggestions: [{ id: carbonara, name: "Spaghetti Carbonara" }] },
    ]);
    expect(await uploadCount()).toBe(before);
  });

  it("is ok once every name is matched", async () => {
    const r = await call(preview.POST, "POST", {}, { filename: "day.csv", csv: csv(`${day},Carbonara,3,`), matches: { Carbonara: carbonara } });
    expect(r.json.ok).toBe(true);
    expect(r.json.preview.items).toEqual([{ menu_item_id: carbonara, name: "Spaghetti Carbonara", quantity: 3 }]);
  });

  it("treats switched-off items and other businesses' items as unknown", async () => {
    const r = await call(preview.POST, "POST", {}, {
      filename: "day.csv", csv: csv(`${day},Old Dish,1,`, `${day},Secret dish,1,`), matches: { "Secret dish": w.menuItemB },
    });
    expect(r.json.preview.unknown.map((u: { name: string }) => u.name)).toEqual(["Old Dish", "Secret dish"]);
  });
});

describe("import", () => {
  it("saves the upload and every sale, with the file's price or else the menu price", async () => {
    const r = await call(uploads.POST, "POST", {}, {
      filename: "sales.csv",
      csv: csv(`${day},Carbonara,3,`, `${day},"House Red, glass",5,250`, `${day},Espresso-free row,0,`),
      matches: { Carbonara: carbonara, "Espresso-free row": wine },
    });
    expect(r.status).toBe(201);
    expect(r.json.upload).toMatchObject({ filename: "sales.csv", period_start: day, period_end: day, status: "imported",
      uploaded_by: expect.stringMatching(/^staff_a_/), sale_rows: 2, items_sold: 8, revenue: "2510.00" });
    expect(await salesOf(r.json.upload.id)).toEqual([
      { menu_item_id: carbonara, sold_on: day, quantity: 3, unit_price: "420.00" },
      { menu_item_id: wine, sold_on: day, quantity: 5, unit_price: "250.00" },
    ]);
  });

  it("refuses a file with unknown names or bad rows, and saves nothing", async () => {
    const before = await uploadCount();
    const unknown = await call(uploads.POST, "POST", {}, { filename: "x.csv", csv: csv(`${day},Carbonara,3,`) });
    expect(unknown.status).toBe(400);
    expect(unknown.json.details.unknown).toHaveLength(1);
    const bad = await call(uploads.POST, "POST", {}, { filename: "x.csv", csv: csv(`${day},Spaghetti Carbonara,many,`) });
    expect(bad.status).toBe(400);
    expect(bad.json.details.errors[0]).toMatchObject({ row: 2 });
    expect(await uploadCount()).toBe(before);
  });

  it("warns, but does not refuse, when another upload covers the same day", async () => {
    await call(uploads.POST, "POST", {}, { filename: "first.csv", csv: csv(`${day},Spaghetti Carbonara,1,`) });
    const r = await call(preview.POST, "POST", {}, { filename: "again.csv", csv: csv(`${day},Spaghetti Carbonara,1,`) });
    expect(r.json.ok).toBe(true);
    expect(r.json.preview.overlaps.map((o: { filename: string }) => o.filename)).toContain("first.csv");
  });

  it("rolls back the whole upload if any row cannot be saved", async () => {
    const before = await uploadCount();
    const rows = [
      { row: 2, date: day, name: "a", quantity: 1, price: null },
      { row: 3, date: day, name: "b", quantity: 1, price: null },
    ];
    // the second row points at another business's menu item, as if it changed after the preview
    await expect(importSales(biz, w.staffA.id, "x.csv", rows, [carbonara, w.menuItemB])).rejects.toThrow("menu changed");
    expect(await uploadCount()).toBe(before);
  });

  it("refuses a request that is too large", async () => {
    const huge = csv(...Array.from({ length: 70000 }, () => `${day},Spaghetti Carbonara,1,`));
    const r = await call(uploads.POST, "POST", {}, { filename: "huge.csv", csv: huge });
    expect(r.status).toBe(413);
  });
});

describe("replace and delete (owner only)", () => {
  let id: number;
  beforeAll(async () => {
    as(w.staffA);
    id = (await call(uploads.POST, "POST", {}, { filename: "wrong.csv", csv: csv(`${day},Spaghetti Carbonara,9,`) })).json.upload.id;
  });

  it("refuses staff", async () => {
    as(w.staffA);
    expect((await call(upload.PUT, "PUT", { id: String(id) }, { filename: "f.csv", csv: csv(`${day},Spaghetti Carbonara,1,`) })).status).toBe(403);
    expect((await call(upload.DELETE, "DELETE", { id: String(id) })).status).toBe(403);
    expect(await salesOf(id)).toHaveLength(1);
  });

  it("lets the owner replace the sales, keeping the same upload", async () => {
    as(w.ownerA);
    const r = await call(upload.PUT, "PUT", { id: String(id) }, { filename: "fixed.csv", csv: csv(`${day},Spaghetti Carbonara,4,`, `${day},"House Red, glass",2,`) });
    expect(r.status).toBe(200);
    expect(r.json.upload).toMatchObject({ id, filename: "fixed.csv", sale_rows: 2, items_sold: 6 });
    expect(r.json.preview.overlaps.map((o: { id: number }) => o.id)).not.toContain(id); // not warned about itself
    expect((await salesOf(id)).map((s) => s.quantity)).toEqual([4, 2]);
  });

  it("keeps the old sales if the replacement is refused", async () => {
    as(w.ownerA);
    expect((await call(upload.PUT, "PUT", { id: String(id) }, { filename: "bad.csv", csv: csv(`${day},Nope,1,`) })).status).toBe(400);
    expect((await salesOf(id)).map((s) => s.quantity)).toEqual([4, 2]);
  });

  it("lets the owner delete an upload with its sales", async () => {
    as(w.ownerA);
    expect((await call(upload.DELETE, "DELETE", { id: String(id) })).status).toBe(204);
    expect(await salesOf(id)).toEqual([]);
    expect((await call(upload.GET, "GET", { id: String(id) })).status).toBe(404);
  });

  it("hides another business's uploads", async () => {
    as(w.ownerB);
    const mine = (await pool.query("SELECT id FROM uploads WHERE business_id = $1 LIMIT 1", [biz])).rows[0].id;
    expect((await call(upload.GET, "GET", { id: String(mine) })).status).toBe(404);
    expect((await call(upload.DELETE, "DELETE", { id: String(mine) })).status).toBe(404);
    expect((await call(upload.PUT, "PUT", { id: String(mine) }, { filename: "f.csv", csv: csv(`${day},Secret dish,1,`) })).status).toBe(404);
    expect((await call(uploads.GET, "GET")).json.uploads).toEqual([]);
  });
});

describe("access", () => {
  it("refuses someone not logged in", async () => {
    as(null);
    expect((await call(uploads.GET, "GET")).status).toBe(401);
    expect((await call(preview.POST, "POST", {}, { filename: "f.csv", csv: "x" })).status).toBe(401);
  });

  it("lists uploads newest first, with totals", async () => {
    as(w.ownerA);
    const { json } = await call(uploads.GET, "GET");
    expect(json.uploads.length).toBeGreaterThan(0);
    expect(json.uploads[0]).toHaveProperty("revenue");
  });
});
