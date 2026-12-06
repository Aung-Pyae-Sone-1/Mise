import { describe, expect, it } from "vitest";
import { reminderView, type ReminderStatus } from "../lib/closing-reminder";

const status = (over: Partial<ReminderStatus> = {}): ReminderStatus => ({
  business_day: "2026-12-07",
  state: "open",
  sales_uploaded: false,
  ingredients_counted: 9,
  ingredients_total: 15,
  done: false,
  ...over,
});
const at = (pathname: string, popupSeenOn: string | null = null) => ({ pathname, popupSeenOn });

describe("closing reminder", () => {
  it("shows nothing before the window opens", () => {
    const v = reminderView(status({ state: "before" }), at("/"));
    expect([v.popup, v.banner]).toEqual([false, false]);
  });

  it("when the window opens: popup and banner, pointing at the sales upload first", () => {
    const v = reminderView(status(), at("/inventory"));
    expect([v.popup, v.banner, v.next]).toEqual([true, true, "/closing"]);
    expect(v.jobs).toBe("Sales not uploaded yet. 9 of 15 counted.");
  });

  it("the popup comes once per business day; the banner stays", () => {
    const v = reminderView(status(), at("/menu", "2026-12-07"));
    expect([v.popup, v.banner]).toEqual([false, true]);
    expect(reminderView(status(), at("/", "2026-12-06")).popup).toBe(true); // seen yesterday: show again today
  });

  it("after the upload it points at the count", () => {
    const v = reminderView(status({ sales_uploaded: true }), at("/"));
    expect(v.next).toBe("/closing/count");
    expect(v.jobs).toBe("Sales uploaded. 9 of 15 counted.");
  });

  it("disappears when both jobs are done", () => {
    const v = reminderView(status({ sales_uploaded: true, ingredients_counted: 15, done: true }), at("/menu"));
    expect([v.popup, v.banner]).toEqual([false, false]);
  });

  it("after the window: no popup, but the banner stays until closing is done", () => {
    const v = reminderView(status({ state: "after" }), at("/menu"));
    expect([v.popup, v.banner]).toEqual([false, true]);
    expect(v.message).toBe("The closing window has ended, but closing is not finished.");
  });

  it("stays quiet on the closing pages, which show their own checklist", () => {
    for (const path of ["/closing", "/closing/count", "/closing/uploads"]) {
      const v = reminderView(status(), at(path));
      expect([v.popup, v.banner]).toEqual([false, false]);
    }
    expect(reminderView(status(), at("/closingtime")).banner).toBe(true); // only the real closing pages
  });

  it("on the home page: the popup, but no banner (the closing card there says the same)", () => {
    const v = reminderView(status(), at("/"));
    expect([v.popup, v.banner]).toEqual([true, false]);
  });

  it("says 'all counted' when every ingredient is counted but the upload is missing", () => {
    expect(reminderView(status({ ingredients_counted: 15 }), at("/")).jobs).toBe("Sales not uploaded yet. All stock counted.");
  });
});
