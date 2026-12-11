import { z } from "zod";
import type { SummaryKind } from "@/lib/queries/summaries";
import { decimal, isoDate, name, positive } from "@/lib/validate";

// Ingredient names are stored in lower case (migration 016): "Basil" is saved as
// "basil", so the same ingredient cannot exist twice with different capitals.
const ingredientName = name.transform((value) => value.toLowerCase());

// .strict() refuses fields we did not list. Without it someone could send
// {"business_id": 2} or {"active": false} where we never meant to allow it.

export const ingredientCreate = z
  .object({
    name: ingredientName,
    unit: z.enum(["g", "ml", "pcs"]),
    cost_per_unit: decimal(12, 4).nullable().optional(),
    min_level: decimal(12, 3).nullable().optional(),
    max_level: decimal(12, 3).nullable().optional(),
  })
  .strict();

// The unit cannot change: old batches, counts and recipes are all in the old unit.
export const ingredientPatch = z
  .object({
    name: ingredientName,
    cost_per_unit: decimal(12, 4).nullable(),
    min_level: decimal(12, 3).nullable(),
    max_level: decimal(12, 3).nullable(),
    active: z.boolean(),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, "Nothing to change");

export const batchCreate = z
  .object({
    qty_received: positive(12, 3),
    unit_cost: decimal(12, 4).optional(), // default: the ingredient's cost per unit
    received_at: isoDate.optional(), // default: today
    expires_at: isoDate.nullable().optional(), // null: does not expire (spaghetti, wine)
  })
  .strict();

export const menuItemCreate = z
  .object({
    name,
    price: decimal(12, 2),
  })
  .strict();

export const menuItemPatch = z
  .object({
    name,
    price: decimal(12, 2),
    active: z.boolean(),
  })
  .partial()
  .strict()
  .refine((p) => Object.keys(p).length > 0, "Nothing to change");

export const recipeQty = z
  .object({
    manual_qty: positive(12, 3),
  })
  .strict();

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "must be a time like 22:00");
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

// The same rules as the database (migration 014), checked here first so the
// owner gets a clear message instead of a general one.
export const hoursUpdate = z
  .object({
    opens_at: clock,
    closes_at: clock,
    closing_window_minutes: z.number().int().min(15).max(180),
  })
  .strict()
  .refine((h) => h.opens_at !== h.closes_at, { path: ["closes_at"], message: "must differ from the opening time" })
  .refine(
    (h) => ((minutesOf(h.closes_at) - minutesOf(h.opens_at) + 1440) % 1440) + h.closing_window_minutes < 1440,
    { path: ["closing_window_minutes"], message: "the closing window must end before the next opening" },
  );

export const stockCount = z
  .object({
    counted_qty: decimal(12, 3), // 0 is allowed: the shelf can be empty
  })
  .strict();

export const discardOrLoss = z
  .object({
    reason: z.enum(["discard", "loss"]), // a 'correction' only ever comes from a stock count
    qty: positive(12, 3),
    note: z.string().trim().max(200).optional(),
  })
  .strict();

// A sales upload: the CSV file's text, sent by the browser as JSON.
// matches: for item names the menu does not know, the chosen menu item id.
export const UPLOAD_MAX_BYTES = 2 * 1024 * 1024;

export const salesUpload = z
  .object({
    filename: z.string().trim().min(1, "is required").max(200, "is too long"),
    csv: z.string().min(1, "is empty"),
    matches: z.record(z.string(), z.number().int().positive()).optional(),
  })
  .strict();

// Which summary the owner asks for: a kind and the first day of its period.
// Whether that period may be summarised is checked by the route, against the database.
const summaryKinds = ["day", "week", "month"] as const satisfies readonly SummaryKind[];

export const summaryRequest = z
  .object({
    kind: z.enum(summaryKinds),
    start: isoDate,
  })
  .strict();
