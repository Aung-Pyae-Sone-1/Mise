import { describe, expect, it } from "vitest";
import { describeChange, whoText } from "../lib/change-text";
import type { ChangeRow } from "../lib/queries/audit";

// How each kind of history row reads on the page.
const base: ChangeRow = {
  id: 1, at: new Date("2026-12-04T15:14:00Z"), user_name: "Ann", user_role: "staff",
  entity: "ingredient", entity_id: 7, entity_name: "pancetta", unit: "g",
  field: "cost_per_unit", old_value: "0.3500", new_value: "0.4200",
};
const row = (patch: Partial<ChangeRow>): ChangeRow => ({ ...base, ...patch });

describe("describeChange", () => {
  it("writes ingredient changes in the page's words and units", () => {
    expect(describeChange(base, "small")).toEqual({ what: "Ingredient: Pancetta", field: "Cost per g", before: "฿0.35", after: "฿0.42" });
    expect(describeChange(row({ field: "cost_per_unit", old_value: "0.0120", new_value: null }), "small"))
      .toMatchObject({ before: "฿0.012", after: "not set" });
    expect(describeChange(row({ field: "min_level", old_value: "1000.000", new_value: "1500.000" }), "large"))
      .toMatchObject({ field: "Minimum", before: "1 kg", after: "1.500 kg" });
    expect(describeChange(row({ field: "name", old_value: "pancetta", new_value: "smoked pancetta" }), "small"))
      .toMatchObject({ field: "Name", before: "Pancetta", after: "Smoked pancetta" });
    expect(describeChange(row({ field: "active", old_value: "true", new_value: "false" }), "small"))
      .toMatchObject({ field: "Status", before: "In use", after: "Switched off" });
  });

  it("writes dish changes with baht and menu words", () => {
    const d = row({ entity: "menu_item", entity_name: "Carbonara", unit: null });
    expect(describeChange({ ...d, field: "price", old_value: "400.00", new_value: "420.00" }, "small"))
      .toEqual({ what: "Dish: Carbonara", field: "Price", before: "฿400", after: "฿420" });
    expect(describeChange({ ...d, field: "active", old_value: "true", new_value: "false" }, "small"))
      .toMatchObject({ before: "On the menu", after: "Off the menu" });
  });

  it("shows replaced and deleted uploads from their stored description", () => {
    const u = row({ entity: "upload", entity_name: null, unit: null });
    expect(describeChange({ ...u, field: "deleted", old_value: "day.csv: 2026-11-28, 241 servings", new_value: null }, "small"))
      .toEqual({ what: "Sales upload", field: "Deleted", before: "day.csv: 2026-11-28, 241 servings", after: null });
    expect(describeChange({ ...u, field: "replaced", old_value: "a.csv: 2026-11-28, 1 serving", new_value: "b.csv: 2026-11-28, 2 servings" }, "small"))
      .toMatchObject({ field: "Replaced", before: "a.csv: 2026-11-28, 1 serving", after: "b.csv: 2026-11-28, 2 servings" });
  });

  it("never hides a row it does not know: it shows it as stored", () => {
    expect(describeChange(row({ field: "colour", old_value: "red", new_value: "blue" }), "small"))
      .toEqual({ what: "ingredient #7", field: "colour", before: "red", after: "blue" });
  });
});

describe("whoText", () => {
  it("names the person and their role", () => {
    expect(whoText(base)).toBe("Ann (staff)");
    expect(whoText(row({ user_name: null, user_role: null }))).toBe("Unknown");
  });
});
