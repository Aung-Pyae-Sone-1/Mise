import { capitalise, formatBaht } from "@/lib/format";
import type { ChangeRow } from "@/lib/queries/audit";
import { formatQuantity, type UnitChoice } from "@/lib/units";

// How one change history row reads on screen. Values are stored as plain text
// (audit_log.old_value / new_value); this only puts them into words.

export type ChangeText = { what: string; field: string; before: string | null; after: string | null };

const NOT_SET = "not set";

function quantity(value: string | null, row: ChangeRow, units: UnitChoice) {
  if (value === null) return NOT_SET;
  return row.unit ? formatQuantity(value, row.unit, units) : value;
}

export function describeChange(row: ChangeRow, units: UnitChoice): ChangeText {
  const v = (value: string | null) => value ?? NOT_SET;

  if (row.entity === "ingredient") {
    const what = `Ingredient: ${row.entity_name ? capitalise(row.entity_name) : `#${row.entity_id}`}`;
    switch (row.field) {
      case "name":
        return { what, field: "Name", before: row.old_value && capitalise(row.old_value), after: row.new_value && capitalise(row.new_value) };
      case "cost_per_unit": {
        // the same way the ingredient page shows it: "฿0.012" per g
        const cost = (x: string | null) => (x === null ? NOT_SET : `฿${Number(x)}`);
        return { what, field: `Cost per ${row.unit ?? "unit"}`, before: cost(row.old_value), after: cost(row.new_value) };
      }
      case "min_level":
        return { what, field: "Minimum", before: quantity(row.old_value, row, units), after: quantity(row.new_value, row, units) };
      case "max_level":
        return { what, field: "Maximum", before: quantity(row.old_value, row, units), after: quantity(row.new_value, row, units) };
      case "active": {
        const state = (x: string | null) => (x === "true" ? "In use" : x === "false" ? "Switched off" : v(x));
        return { what, field: "Status", before: state(row.old_value), after: state(row.new_value) };
      }
    }
  }

  if (row.entity === "menu_item") {
    const what = `Dish: ${row.entity_name ?? `#${row.entity_id}`}`;
    switch (row.field) {
      case "name":
        return { what, field: "Name", before: v(row.old_value), after: v(row.new_value) };
      case "price": {
        const price = (x: string | null) => (x === null ? NOT_SET : formatBaht(x));
        return { what, field: "Price", before: price(row.old_value), after: price(row.new_value) };
      }
      case "active": {
        const state = (x: string | null) => (x === "true" ? "On the menu" : x === "false" ? "Off the menu" : v(x));
        return { what, field: "Status", before: state(row.old_value), after: state(row.new_value) };
      }
    }
  }

  if (row.entity === "upload") {
    if (row.field === "replaced") return { what: "Sales upload", field: "Replaced", before: row.old_value, after: row.new_value };
    if (row.field === "deleted") return { what: "Sales upload", field: "Deleted", before: row.old_value, after: null };
  }

  // A field this page does not know yet: show it as it is stored, never hide it.
  return { what: `${row.entity} #${row.entity_id}`, field: row.field, before: row.old_value, after: row.new_value };
}

// "Ann (owner)"; a row whose user is unknown still shows.
export function whoText(row: ChangeRow): string {
  return row.user_name ? `${row.user_name} (${row.user_role})` : "Unknown";
}
