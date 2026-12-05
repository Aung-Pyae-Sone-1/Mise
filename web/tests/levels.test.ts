import { describe, expect, it } from "vitest";
import { expiryLevel, isBelowMinimum } from "../lib/levels";

describe("expiryLevel", () => {
  it("follows the plan: 0-2 days urgent, 3-5 soon, 6-7 later", () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(expiryLevel)).toEqual([
      "urgent", "urgent", "urgent", "soon", "soon", "soon", "later", "later",
    ]);
  });
});

describe("isBelowMinimum", () => {
  it("is true only when stock is strictly below the minimum", () => {
    expect(isBelowMinimum("799.999", "800")).toBe(true);
    expect(isBelowMinimum("800.000", "800.000")).toBe(false);
    expect(isBelowMinimum("800.001", "800")).toBe(false);
    expect(isBelowMinimum("0", "0.001")).toBe(true);
  });

  it("is never true when no minimum is set", () => {
    expect(isBelowMinimum("0", null)).toBe(false);
  });
});
