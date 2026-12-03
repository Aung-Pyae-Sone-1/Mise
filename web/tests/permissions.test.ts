import { describe, expect, it } from "vitest";
import { authorize, HttpError } from "../lib/auth/authorize";
import { can, PERMISSIONS, type Action } from "../lib/auth/permissions";
import type { ActiveUser } from "../lib/queries/users";

const owner: ActiveUser = { id: 1, businessId: 1, name: "Owner", role: "owner" };
const staff: ActiveUser = { id: 2, businessId: 1, name: "Staff", role: "staff" };
const actions = Object.keys(PERMISSIONS) as Action[];

function statusOf(fn: () => unknown): number | "ok" {
  try {
    fn();
    return "ok";
  } catch (err) {
    if (err instanceof HttpError) return err.status;
    throw err;
  }
}

describe("permissions table (plan section 5)", () => {
  it("lets the owner do everything", () => {
    for (const action of actions) expect(can("owner", action)).toBe(true);
  });

  it("lets staff do exactly these and nothing else", () => {
    expect(actions.filter((a) => can("staff", a)).sort()).toEqual(
      ["editInventory", "recordDiscard", "uploadSales", "viewDashboard"],
    );
  });
});

describe("authorize", () => {
  it("answers 401 when nobody is logged in (or the user was disabled)", () => {
    expect(statusOf(() => authorize(null))).toBe(401);
    expect(statusOf(() => authorize(null, "viewDashboard"))).toBe(401);
  });

  it("answers 403 when staff try an owner-only action", () => {
    for (const action of ["deleteUpload", "editMenu", "viewReports", "editSettings", "manageTeam"] as const) {
      expect(statusOf(() => authorize(staff, action))).toBe(403);
    }
  });

  it("lets staff do staff actions, and anyone logged in pass without an action", () => {
    expect(authorize(staff, "uploadSales")).toBe(staff);
    expect(authorize(staff)).toBe(staff);
    expect(authorize(owner, "manageTeam")).toBe(owner);
  });
});
