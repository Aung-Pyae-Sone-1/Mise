import { describe, expect, it } from "vitest";
import { formatQuantity, parseUnitChoice } from "../lib/units";

describe("formatQuantity", () => {
  it("shows the stored unit when g / ml is chosen", () => {
    expect(formatQuantity("15905.671", "g", "small")).toBe("15,905.671 g");
    expect(formatQuantity("500.000", "ml", "small")).toBe("500 ml");
  });

  it("converts to kg and L when kg / L is chosen", () => {
    expect(formatQuantity("15905.671", "g", "large")).toBe("15.905 kg");
    expect(formatQuantity("10000.000", "g", "large")).toBe("10 kg");
    expect(formatQuantity("1500", "ml", "large")).toBe("1.500 L");
    expect(formatQuantity("60.000", "g", "large")).toBe("0.060 kg");
  });

  it("shows whole numbers without decimals and anything else with exactly 3", () => {
    expect(formatQuantity("826.000", "g", "small")).toBe("826 g");
    expect(formatQuantity("826.4", "g", "small")).toBe("826.400 g");
    expect(formatQuantity("999.960", "g", "small")).toBe("999.960 g");
  });

  it("cuts off after 3 decimals and never rounds up", () => {
    expect(formatQuantity("999.960", "g", "large")).toBe("0.999 kg");
    expect(formatQuantity("999.999", "g", "large")).toBe("0.999 kg");
    expect(formatQuantity("1.23456", "pcs", "small")).toBe("1.234 pcs");
  });

  it("never converts pieces", () => {
    expect(formatQuantity("211.000", "pcs", "large")).toBe("211 pcs");
    expect(formatQuantity("1.9", "pcs", "large")).toBe("1.900 pcs");
  });

  it("is exact where JavaScript decimals are not", () => {
    // 0.1 + 0.2 = 0.30000000000000004 in JavaScript; whole thousandths have no such error.
    expect(formatQuantity("0.300", "g", "small")).toBe("0.300 g");
    expect(formatQuantity("123456789.123", "g", "large")).toBe("123,456.789 kg");
  });

  it("keeps the minus sign of a negative amount, such as a correction", () => {
    expect(formatQuantity("-180", "g", "large")).toBe("-0.180 kg");
    expect(formatQuantity("-180.500", "g", "small")).toBe("-180.500 g");
  });

  it("refuses text that is not an amount", () => {
    expect(() => formatQuantity("12 kg", "g", "small")).toThrow();
  });
});

describe("parseUnitChoice", () => {
  it("accepts the two choices and falls back to g / ml for anything else", () => {
    expect(parseUnitChoice("large")).toBe("large");
    expect(parseUnitChoice("small")).toBe("small");
    expect(parseUnitChoice(undefined)).toBe("small");
    expect(parseUnitChoice("tons")).toBe("small");
  });
});
