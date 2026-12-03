import { z } from "zod";
import { decimal, isoDate, name, positive } from "@/lib/validate";

// .strict() refuses fields we did not list. Without it someone could send
// {"business_id": 2} or {"active": false} where we never meant to allow it.

export const ingredientCreate = z
  .object({
    name,
    unit: z.enum(["g", "ml", "pcs"]),
    cost_per_unit: decimal(12, 4).nullable().optional(),
    min_level: decimal(12, 3).nullable().optional(),
    max_level: decimal(12, 3).nullable().optional(),
  })
  .strict();

// The unit cannot change: old batches, counts and recipes are all in the old unit.
export const ingredientPatch = z
  .object({
    name,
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
