import type { Role } from "@/lib/queries/users";

// The plan's permissions table (section 5), as code. One place to read and change.
export const PERMISSIONS = {
  viewDashboard:     ["owner", "staff"],
  editInventory:     ["owner", "staff"], // ingredients, batches, stock counts, cost per unit
  recordDiscard:     ["owner", "staff"], // discard or loss
  uploadSales:       ["owner", "staff"],
  deleteUpload:      ["owner"],          // delete or replace an upload
  editMenu:          ["owner"],          // menu items and recipes
  viewReports:       ["owner"],          // cost, margin, waste
  editSettings:      ["owner"],          // opening hours and closing window
  manageTeam:        ["owner"],
} as const satisfies Record<string, readonly Role[]>;

export type Action = keyof typeof PERMISSIONS;

export function can(role: Role, action: Action): boolean {
  return (PERMISSIONS[action] as readonly Role[]).includes(role);
}
