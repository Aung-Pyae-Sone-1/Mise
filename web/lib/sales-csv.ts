import { CsvError, parseCsv } from "@/lib/csv";

// Turns the text of a sales CSV into checked rows. Pure: no database here.
// Required columns: date, item_name, quantity. Optional: price. Any order.

export const MAX_ROWS = 5000;

export type SaleRow = {
  row: number; // row number in the file (the header is row 1)
  date: string; // "YYYY-MM-DD"
  name: string; // item name as written in the file
  quantity: number; // whole number >= 1
  price: string | null; // price per item from the file, or null to use the menu price
};

export type Checked = {
  rows: SaleRow[];
  skippedZero: number; // rows with quantity 0 are skipped, not errors
  errors: { row: number; message: string }[];
};

const isRealDate = (s: string) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

export function checkSalesCsv(text: string, today: string): Checked {
  const errors: Checked["errors"] = [];
  let table: string[][];
  try {
    table = parseCsv(text);
  } catch (err) {
    if (err instanceof CsvError) return { rows: [], skippedZero: 0, errors: [{ row: err.row, message: err.message }] };
    throw err;
  }
  if (table.length === 0) return { rows: [], skippedZero: 0, errors: [{ row: 1, message: "The file is empty" }] };
  if (table.length - 1 > MAX_ROWS) {
    return { rows: [], skippedZero: 0, errors: [{ row: 1, message: `More than ${MAX_ROWS} rows; split the file` }] };
  }

  const header = table[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const missing = ["date", "item_name", "quantity"].filter((c) => col(c) === -1);
  if (missing.length > 0) {
    return { rows: [], skippedZero: 0, errors: [{ row: 1, message: `Missing column(s): ${missing.join(", ")}` }] };
  }
  const [iDate, iName, iQty, iPrice] = [col("date"), col("item_name"), col("quantity"), col("price")];

  const rows: SaleRow[] = [];
  let skippedZero = 0;
  table.slice(1).forEach((cells, k) => {
    const row = k + 2;
    if (cells.length !== header.length) {
      errors.push({ row, message: `has ${cells.length} fields, the header has ${header.length}` });
      return;
    }
    const date = cells[iDate].trim();
    const name = cells[iName].trim().replace(/\s+/g, " ");
    const qtyText = cells[iQty].trim();
    const priceText = iPrice === -1 ? "" : cells[iPrice].trim();
    const problems: string[] = [];

    if (!isRealDate(date)) problems.push(`date "${date}" is not a date like 2026-11-29`);
    else if (date > today) problems.push(`date ${date} is in the future`);
    if (name === "") problems.push("item_name is empty");
    if (name.length > 100) problems.push("item_name is too long");
    if (!/^\d{1,6}$/.test(qtyText)) problems.push(`quantity "${qtyText}" is not a whole number`);
    if (priceText !== "" && !/^\d{1,10}(\.\d{1,2})?$/.test(priceText)) {
      problems.push(`price "${priceText}" is not a price like 280 or 280.50`);
    }

    if (problems.length > 0) {
      errors.push({ row, message: problems.join("; ") });
      return;
    }
    const quantity = Number(qtyText);
    if (quantity === 0) {
      skippedZero++;
      return;
    }
    rows.push({ row, date, name, quantity, price: priceText === "" ? null : priceText });
  });

  if (errors.length === 0 && rows.length === 0) errors.push({ row: 1, message: "No sales rows in the file" });
  return { rows, skippedZero, errors };
}

// ---- matching item names to the menu ----------------------------------------

export type MenuEntry = { id: number; name: string };

const key = (s: string) => s.trim().replace(/\s+/g, " ").toLowerCase();
const words = (s: string) => new Set(key(s).split(/[^a-z0-9]+/).filter(Boolean));

// Up to 3 menu items that look like the unknown name. "Carbonara" finds
// "Spaghetti Carbonara": one name contains the other, or they share words.
export function suggest(name: string, menu: MenuEntry[]): MenuEntry[] {
  const k = key(name);
  const w = words(name);
  return menu
    .map((m) => {
      const mk = key(m.name);
      const shared = [...words(m.name)].filter((x) => w.has(x)).length;
      const score = (mk.includes(k) || k.includes(mk) ? 10 : 0) + shared;
      return { m, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || a.m.name.localeCompare(b.m.name))
    .slice(0, 3)
    .map((s) => s.m);
}

export type Matched = {
  // menu item id for each row (same order as rows), or null if still unknown
  itemIds: (number | null)[];
  unknown: { name: string; rows: number; suggestions: MenuEntry[] }[];
};

// A name matches a menu item when they are equal ignoring capitals and extra
// spaces. Other names need a choice from the person uploading: `matches` maps
// the name as written in the file to a menu item id.
export function matchNames(rows: SaleRow[], menu: MenuEntry[], matches: Record<string, number> = {}): Matched {
  const byKey = new Map(menu.map((m) => [key(m.name), m.id]));
  const validIds = new Set(menu.map((m) => m.id));
  const chosen = new Map(
    Object.entries(matches)
      .filter(([, id]) => validIds.has(id))
      .map(([name, id]) => [key(name), id]),
  );

  const unknownCount = new Map<string, { name: string; rows: number }>();
  const itemIds = rows.map((r) => {
    const id = byKey.get(key(r.name)) ?? chosen.get(key(r.name)) ?? null;
    if (id === null) {
      const u = unknownCount.get(key(r.name)) ?? { name: r.name, rows: 0 };
      u.rows++;
      unknownCount.set(key(r.name), u);
    }
    return id;
  });

  return {
    itemIds,
    unknown: [...unknownCount.values()].map((u) => ({ ...u, suggestions: suggest(u.name, menu) })),
  };
}
