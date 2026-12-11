import { pool } from "../../lib/db";

// Small helpers to build a sales history in a test business.

export const dish = async (businessId: number, name: string, price: number, active = true) =>
  (await pool.query("INSERT INTO menu_items (business_id, name, price, active) VALUES ($1, $2, $3, $4) RETURNING id",
    [businessId, name, price, active])).rows[0].id as number;

// One upload per day, like a real closing: { dishId: quantity }, at the menu price.
export async function sellOn(businessId: number, userId: number, day: string, quantities: Record<number, number>) {
  const upload = (await pool.query(
    `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
     VALUES ($1, $2, $3, $4, $4, 'imported') RETURNING id`,
    [businessId, userId, `sales_${day}.csv`, day],
  )).rows[0].id as number;
  for (const [menuItemId, quantity] of Object.entries(quantities)) {
    if (quantity === 0) continue;
    await pool.query(
      `INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
       SELECT $1, id, $2, $3, $4, price FROM menu_items WHERE id = $5`,
      [businessId, upload, day, quantity, Number(menuItemId)],
    );
  }
  return upload;
}

// Every day from..to (inclusive), as "YYYY-MM-DD".
export function days(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}
