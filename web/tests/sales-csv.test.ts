import { describe, expect, it } from "vitest";
import { checkSalesCsv, matchNames, suggest } from "../lib/sales-csv";

const TODAY = "2026-12-04";
const MENU = [
  { id: 1, name: "Spaghetti Carbonara" },
  { id: 2, name: "House Red, glass" },
  { id: 3, name: "House Red, bottle" },
  { id: 4, name: "Espresso" },
];

describe("checkSalesCsv", () => {
  it("reads good rows, in any column order, with or without a price", () => {
    const r = checkSalesCsv('quantity,Item_Name,date,price\n3,"House Red, glass",2026-12-03,250\n2,Espresso,2026-12-03,\n', TODAY);
    expect(r.errors).toEqual([]);
    expect(r.rows).toEqual([
      { row: 2, date: "2026-12-03", name: "House Red, glass", quantity: 3, price: "250" },
      { row: 3, date: "2026-12-03", name: "Espresso", quantity: 2, price: null },
    ]);
  });

  it("skips rows with quantity 0 and counts them", () => {
    const r = checkSalesCsv("date,item_name,quantity\n2026-12-03,Espresso,0\n2026-12-03,Espresso,1", TODAY);
    expect(r.skippedZero).toBe(1);
    expect(r.rows).toHaveLength(1);
  });

  it("lists every bad row with what is wrong", () => {
    const r = checkSalesCsv(
      [
        "date,item_name,quantity,price",
        "2026-02-30,Espresso,1,",
        "2026-12-05,Espresso,1,",
        "2026-12-03,,1,",
        "2026-12-03,Espresso,1.5,",
        "2026-12-03,Espresso,-2,",
        "2026-12-03,Espresso,1,12.345",
        "2026-12-03,Espresso,1",
      ].join("\n"),
      TODAY,
    );
    expect(r.rows).toEqual([]);
    expect(r.errors.map((e) => e.row)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(r.errors[0].message).toContain("not a date");
    expect(r.errors[1].message).toContain("future");
    expect(r.errors[2].message).toContain("item_name is empty");
    expect(r.errors[3].message).toContain("not a whole number");
    expect(r.errors[5].message).toContain("price");
    expect(r.errors[6].message).toContain("3 fields");
  });

  it("refuses a file without the needed columns, an empty file and broken quoting", () => {
    expect(checkSalesCsv("day,item,qty\n2026-12-03,Espresso,1", TODAY).errors[0].message).toContain("date, item_name, quantity");
    expect(checkSalesCsv("", TODAY).errors[0].message).toContain("empty");
    expect(checkSalesCsv("date,item_name,quantity\n", TODAY).errors[0].message).toContain("No sales rows");
    expect(checkSalesCsv('date,item_name,quantity\n2026-12-03,"Espresso,1', TODAY).errors[0].row).toBe(2);
  });

  it("refuses more than 5000 rows", () => {
    const big = "date,item_name,quantity\n" + "2026-12-03,Espresso,1\n".repeat(5001);
    expect(checkSalesCsv(big, TODAY).errors[0].message).toContain("5000");
  });
});

describe("matching names to the menu", () => {
  it("matches ignoring capitals and extra spaces", () => {
    const rows = checkSalesCsv('date,item_name,quantity\n2026-12-03,"house  red, GLASS",1', TODAY).rows;
    expect(matchNames(rows, MENU)).toEqual({ itemIds: [2], unknown: [] });
  });

  it("lists unknown names once, with how many rows and suggestions", () => {
    const rows = checkSalesCsv("date,item_name,quantity\n2026-12-02,Carbonara,3\n2026-12-03,Carbonara,4\n2026-12-03,Espresso,1", TODAY).rows;
    const m = matchNames(rows, MENU);
    expect(m.itemIds).toEqual([null, null, 4]);
    expect(m.unknown).toEqual([{ name: "Carbonara", rows: 2, suggestions: [{ id: 1, name: "Spaghetti Carbonara" }] }]);
  });

  it("uses the person's choice for an unknown name, but only a real menu item", () => {
    const rows = checkSalesCsv("date,item_name,quantity\n2026-12-03,Carbonara,3", TODAY).rows;
    expect(matchNames(rows, MENU, { carbonara: 1 }).itemIds).toEqual([1]);
    expect(matchNames(rows, MENU, { Carbonara: 999 }).unknown).toHaveLength(1); // not on this menu
  });

  it("suggests the closest items first", () => {
    expect(suggest("House Red", MENU).map((m) => m.id)).toEqual([3, 2]);
    expect(suggest("Tiramisu", MENU)).toEqual([]);
  });
});
