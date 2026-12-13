import { HttpError } from "@/lib/auth/authorize";
import { pool, withTransaction } from "@/lib/db";
import { currentBusinessDay } from "@/lib/queries/business";
import { writeAudit } from "@/lib/queries/audit";
import { clearSummaries } from "@/lib/queries/summaries";
import { checkSalesCsv, matchNames, type SaleRow } from "@/lib/sales-csv";

// ---- preview: check everything, save nothing ---------------------------------

export type Prepared = {
  ok: boolean; // true when the file can be imported as it is
  rows: SaleRow[];
  itemIds: (number | null)[];
  preview: {
    rows: number;
    skipped_zero: number;
    period_start: string | null;
    period_end: string | null;
    total_quantity: number;
    errors: { row: number; message: string }[];
    unknown: { name: string; rows: number; suggestions: { id: number; name: string }[] }[];
    overlaps: { id: number; filename: string; period_start: string; period_end: string }[];
    items: { menu_item_id: number; name: string; quantity: number }[];
  };
};

export async function prepareUpload(
  businessId: number,
  csv: string,
  matches: Record<string, number> = {},
  replacingId: number | null = null,
): Promise<Prepared> {
  const today = await currentBusinessDay(businessId);
  const checked = checkSalesCsv(csv, today);

  // only ACTIVE items of THIS business can be matched
  const menu = (
    await pool.query<{ id: number; name: string }>(
      `SELECT id, name FROM menu_items WHERE business_id = $1 AND active ORDER BY name`,
      [businessId],
    )
  ).rows;
  const matched = matchNames(checked.rows, menu, matches);

  const dates = checked.rows.map((r) => r.date).sort();
  const start = dates[0] ?? null;
  const end = dates[dates.length - 1] ?? null;

  // No duplicate rule (plan section 2), but warn when another upload covers the same days.
  const overlaps =
    start === null
      ? []
      : (
          await pool.query(
            `SELECT id, filename, period_start, period_end FROM uploads
              WHERE business_id = $1 AND status = 'imported'
                AND period_start <= $3 AND period_end >= $2
                AND id IS DISTINCT FROM $4
              ORDER BY period_start`,
            [businessId, start, end, replacingId],
          )
        ).rows;

  const names = new Map(menu.map((m) => [m.id, m.name]));
  const perItem = new Map<number, number>();
  checked.rows.forEach((r, i) => {
    const id = matched.itemIds[i];
    if (id !== null) perItem.set(id, (perItem.get(id) ?? 0) + r.quantity);
  });

  return {
    ok: checked.errors.length === 0 && matched.unknown.length === 0,
    rows: checked.rows,
    itemIds: matched.itemIds,
    preview: {
      rows: checked.rows.length,
      skipped_zero: checked.skippedZero,
      period_start: start,
      period_end: end,
      total_quantity: checked.rows.reduce((sum, r) => sum + r.quantity, 0),
      errors: checked.errors.slice(0, 50), // enough to fix the file; a broken file can have thousands
      unknown: matched.unknown,
      overlaps,
      items: [...perItem].map(([id, quantity]) => ({ menu_item_id: id, name: names.get(id) ?? "", quantity })),
    },
  };
}

// ---- import: all rows or none --------------------------------------------------

export async function importSales(
  businessId: number,
  userId: number,
  filename: string,
  rows: SaleRow[],
  itemIds: number[],
  replaceId: number | null = null,
) {
  const dates = rows.map((r) => r.date).sort();
  const [start, end] = [dates[0], dates[dates.length - 1]];

  return withTransaction(async (db) => {
    let uploadId: number;
    let oldFile: UploadFacts | null = null; // set when replacing
    if (replaceId !== null) {
      // Replace: keep the upload's id, throw away its old sales.
      const found = await db.query<UploadFacts>(
        `SELECT ${UPLOAD_FACTS} FROM uploads u WHERE u.id = $1 AND u.business_id = $2 FOR UPDATE`,
        [replaceId, businessId],
      );
      if (found.rowCount === 0) throw new HttpError(404, "Not found");
      oldFile = found.rows[0];
      await db.query(`DELETE FROM sales WHERE upload_id = $1`, [replaceId]);
      // The OLD file's days lose their sales: their summaries no longer match.
      await clearSummaries(db, businessId, found.rows[0].period_start, found.rows[0].period_end);
      await db.query(
        `UPDATE uploads SET filename = $2, period_start = $3, period_end = $4, uploaded_by = $5,
                status = 'imported', created_at = now()
          WHERE id = $1`,
        [replaceId, filename, start, end, userId],
      );
      uploadId = replaceId;
    } else {
      const { rows: created } = await db.query<{ id: number }>(
        `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
         VALUES ($1, $2, $3, $4, $5, 'imported') RETURNING id`,
        [businessId, userId, filename, start, end],
      );
      uploadId = created[0].id;
    }

    // Every sale in ONE statement: unnest() turns the arrays into rows.
    // The JOIN only finds active menu items of this business, and the price is
    // the file's price, or else today's menu price (kept for ever in unit_price).
    // A JOIN may return rows in any order, so WITH ORDINALITY numbers the file's
    // lines and ORDER BY keeps that order: sales ids then follow the file.
    const inserted = await db.query(
      `INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price)
       SELECT $1, m.id, $2, r.sold_on, r.quantity, COALESCE(r.price, m.price)
         FROM unnest($3::bigint[], $4::date[], $5::int[], $6::numeric[])
              WITH ORDINALITY AS r(item_id, sold_on, quantity, price, line)
         JOIN menu_items m ON m.id = r.item_id AND m.business_id = $1 AND m.active
        ORDER BY r.line`,
      [businessId, uploadId, itemIds, rows.map((r) => r.date), rows.map((r) => r.quantity), rows.map((r) => r.price)],
    );
    // If a menu item was switched off since the preview, some rows found no item.
    // Throwing here rolls back the whole upload: all rows or none.
    if (inserted.rowCount !== rows.length) {
      throw new HttpError(409, "The menu changed since the preview. Preview the file again.");
    }
    // The new file's days have new sales: summaries of those days (or compared
    // with them) no longer match. Same transaction, so both happen or neither.
    await clearSummaries(db, businessId, start, end);
    if (oldFile) {
      // Change history: which file was replaced by which.
      const newFile = (await db.query<UploadFacts>(`SELECT ${UPLOAD_FACTS} FROM uploads u WHERE u.id = $1`, [uploadId])).rows[0];
      await writeAudit(db, businessId, userId, "upload", uploadId, [
        { field: "replaced", before: describeUpload(oldFile), after: describeUpload(newFile) },
      ]);
    }
    return getUpload(businessId, uploadId, db);
  });
}

// ---- list, read, delete ----------------------------------------------------------

type Queryable = { query: typeof pool.query };

const UPLOAD_SELECT = `
  SELECT u.id, u.filename, u.period_start, u.period_end, u.status, u.created_at, p.name AS uploaded_by,
         count(s.id) AS sale_rows,
         COALESCE(sum(s.quantity), 0) AS items_sold,
         COALESCE(sum(s.quantity * s.unit_price), 0) AS revenue
    FROM uploads u
    JOIN users p ON p.id = u.uploaded_by
    LEFT JOIN sales s ON s.upload_id = u.id`;

export async function getUpload(businessId: number, id: number, db: Queryable = pool) {
  const { rows } = await db.query(`${UPLOAD_SELECT} WHERE u.id = $1 AND u.business_id = $2 GROUP BY u.id, p.name`, [id, businessId]);
  return rows[0] ?? null;
}

export async function listUploads(businessId: number) {
  const { rows } = await pool.query(
    `${UPLOAD_SELECT} WHERE u.business_id = $1 GROUP BY u.id, p.name ORDER BY u.period_end DESC, u.id DESC LIMIT 60`,
    [businessId],
  );
  return rows;
}

// ---- today's sample file ------------------------------------------------------

// A visitor of the live demo has no sales file of their own, so the upload page
// offers one for today (GET /api/uploads/sample). It copies a real day of this
// business: the same weekday one week earlier, so it looks like a normal day for
// this weekday; if that day had no sales, the newest earlier day that had.
// Only dishes still on the menu, with their names exactly as on the menu, so the
// file passes the upload checks as it is. null: no earlier sales to copy.
export type SampleSales = { copied_from: string; rows: { name: string; quantity: number }[] };

export async function sampleSalesForDay(businessId: number, day: string): Promise<SampleSales | null> {
  const { rows } = await pool.query<{ copied_from: string; name: string; quantity: number }>(
    `WITH source AS (
       SELECT COALESCE(
                (SELECT $2::date - 7 WHERE EXISTS (SELECT 1 FROM sales WHERE business_id = $1 AND sold_on = $2::date - 7)),
                (SELECT max(sold_on) FROM sales WHERE business_id = $1 AND sold_on < $2::date)
              ) AS day
     )
     SELECT source.day::text AS copied_from, m.name, sum(s.quantity)::int AS quantity
       FROM source
       JOIN sales s ON s.business_id = $1 AND s.sold_on = source.day
       JOIN menu_items m ON m.id = s.menu_item_id AND m.business_id = $1 AND m.active
      GROUP BY source.day, m.id, m.name
      ORDER BY m.id`,
    [businessId, day],
  );
  if (rows.length === 0) return null;
  return { copied_from: rows[0].copied_from, rows: rows.map((r) => ({ name: r.name, quantity: r.quantity })) };
}

// Deleting an upload removes its sales too (ON DELETE CASCADE), the summaries
// of its days, and writes the change history, in one transaction. The history
// row describes the file in words, because the upload row itself is gone.
export async function deleteUpload(businessId: number, userId: number, id: number): Promise<boolean> {
  return withTransaction(async (db) => {
    const found = await db.query<UploadFacts>(
      `SELECT ${UPLOAD_FACTS} FROM uploads u WHERE u.id = $1 AND u.business_id = $2 FOR UPDATE`,
      [id, businessId],
    );
    if (found.rowCount === 0) return false;
    const file = found.rows[0];
    await db.query(`DELETE FROM uploads WHERE id = $1`, [id]);
    await clearSummaries(db, businessId, file.period_start, file.period_end);
    await writeAudit(db, businessId, userId, "upload", id, [
      { field: "deleted", before: describeUpload(file), after: null },
    ]);
    return true;
  });
}

// ---- the words for the change history ----------------------------------------------

// servings: sum() of an integer column is a BIGINT, which lib/db.ts turns into a number.
type UploadFacts = { filename: string; period_start: string; period_end: string; servings: number };

const UPLOAD_FACTS = `u.filename, u.period_start, u.period_end,
  (SELECT COALESCE(sum(s.quantity), 0) FROM sales s WHERE s.upload_id = u.id) AS servings`;

// "sales_2026-11-28.csv: 2026-11-28, 241 servings". Dates as YYYY-MM-DD, so the
// text never depends on how a page happens to format dates.
export function describeUpload(f: UploadFacts): string {
  const days = f.period_start === f.period_end ? f.period_start : `${f.period_start} to ${f.period_end}`;
  return `${f.filename}: ${days}, ${f.servings} ${f.servings === 1 ? "serving" : "servings"}`;
}
