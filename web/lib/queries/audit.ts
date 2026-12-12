import { pool } from "@/lib/db";

// The change history (audit_log, plan section 2: Change history).
// Rows are written by the functions that make the change, INSIDE their
// transaction: the change and its history row are saved together, or neither.

type Queryable = { query: typeof pool.query };

export type AuditEntity = "ingredient" | "menu_item" | "upload";

// One field before and after. Both values must come FROM THE DATABASE (the row
// read before the change, and the row RETURNING after it). Then comparing the
// text is enough: Postgres writes a NUMERIC(12,4) always with 4 decimals, so a
// cost typed as "0.42" or "0.4200" is "0.4200" on both sides and is not logged.
export type FieldChange = { field: string; before: unknown; after: unknown };

const asText = (value: unknown) => (value === null || value === undefined ? null : String(value));

// Writes one audit_log row per field that really changed, in ONE statement.
// Returns how many rows it wrote.
export async function writeAudit(
  db: Queryable,
  businessId: number,
  userId: number,
  entity: AuditEntity,
  entityId: number,
  changes: FieldChange[],
): Promise<number> {
  const changed = changes.filter((c) => asText(c.before) !== asText(c.after));
  if (changed.length === 0) return 0;
  await db.query(
    `INSERT INTO audit_log (business_id, user_id, entity, entity_id, field, old_value, new_value)
     SELECT $1, $2, $3, $4, c.field, c.old_value, c.new_value
       FROM unnest($5::text[], $6::text[], $7::text[]) AS c(field, old_value, new_value)`,
    [businessId, userId, entity, entityId,
     changed.map((c) => c.field), changed.map((c) => asText(c.before)), changed.map((c) => asText(c.after))],
  );
  return changed.length;
}

// ---- reading the history ------------------------------------------------------------

export type ChangeRow = {
  id: number;
  at: Date;
  user_name: string | null;
  user_role: "owner" | "staff" | null;
  entity: AuditEntity;
  entity_id: number;
  entity_name: string | null; // the ingredient's or dish's name today; null for uploads
  unit: "g" | "ml" | "pcs" | null; // the ingredient's unit, to show min, max and cost
  field: string;
  old_value: string | null;
  new_value: string | null;
};

export const CHANGES_PER_PAGE = 50;

// The newest changes first, 50 at a time. "Older changes" passes the id of the
// last row shown, and the next page starts just after it.
//
// Keyset paging: WHERE (at, id) < (the last row's at, its id). The database
// jumps straight there with the index audit_log (business_id, at), however far
// back the owner goes. OFFSET 5000 would read and throw away 5000 rows first.
// id breaks ties: rows written in one transaction share the same time.
// A cursor id from another business finds no row, so the page is simply empty.
export async function listChanges(
  businessId: number,
  beforeId: number | null,
): Promise<{ rows: ChangeRow[]; more: boolean }> {
  const { rows } = await pool.query<ChangeRow>(
    `SELECT a.id, a.at, u.name AS user_name, u.role AS user_role,
            a.entity, a.entity_id,
            COALESCE(i.name, m.name) AS entity_name, i.unit,
            a.field, a.old_value, a.new_value
       FROM audit_log a
       LEFT JOIN users u       ON u.id = a.user_id
       LEFT JOIN ingredients i ON a.entity = 'ingredient' AND i.id = a.entity_id AND i.business_id = a.business_id
       LEFT JOIN menu_items m  ON a.entity = 'menu_item'  AND m.id = a.entity_id AND m.business_id = a.business_id
      WHERE a.business_id = $1
        AND ($2::bigint IS NULL
             OR (a.at, a.id) < (SELECT c.at, c.id FROM audit_log c WHERE c.id = $2 AND c.business_id = $1))
      ORDER BY a.at DESC, a.id DESC
      LIMIT $3`,
    [businessId, beforeId, CHANGES_PER_PAGE + 1], // one extra row tells whether there is an older page
  );
  return { rows: rows.slice(0, CHANGES_PER_PAGE), more: rows.length > CHANGES_PER_PAGE };
}
