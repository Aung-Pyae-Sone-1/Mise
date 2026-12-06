import { describe, expect, it } from "vitest";
import { formatQuantity, parseUnitChoice, toChosenAmount, toStoredAmount, unitLabel } from "../lib/units";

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

describe("toStoredAmount", () => {
  it("keeps g, ml and pcs as typed when g / ml is chosen", () => {
    expect(toStoredAmount("500", "g", "small")).toEqual({ ok: true, value: "500" });
    expect(toStoredAmount(" 12.5 ", "ml", "small")).toEqual({ ok: true, value: "12.500" });
    expect(toStoredAmount("3", "pcs", "large")).toEqual({ ok: true, value: "3" });
  });

  it("turns kg into g and L into ml, exactly", () => {
    expect(toStoredAmount("5", "g", "large")).toEqual({ ok: true, value: "5000" });
    expect(toStoredAmount("1.25", "g", "large")).toEqual({ ok: true, value: "1250" });
    expect(toStoredAmount("0.000001", "g", "large")).toEqual({ ok: true, value: "0.001" });
    expect(toStoredAmount("0.3", "ml", "large")).toEqual({ ok: true, value: "300" });
  });

  it("refuses more decimals than the database can keep", () => {
    expect(toStoredAmount("1.2345", "g", "small")).toMatchObject({ ok: false, error: "at most 3 decimals in g" });
    expect(toStoredAmount("1.0000001", "g", "large")).toMatchObject({ ok: false, error: "at most 6 decimals in kg" });
  });

  it("refuses anything that is not a plain number", () => {
    for (const bad of ["", "abc", "-5", "1,5", "1e3", "5 kg"]) {
      expect(toStoredAmount(bad, "g", "small").ok).toBe(false);
    }
  });
});

describe("unitLabel", () => {
  it("names the unit the person sees", () => {
    expect(unitLabel("g", "large")).toBe("kg");
    expect(unitLabel("ml", "large")).toBe("L");
    expect(unitLabel("pcs", "large")).toBe("pcs");
    expect(unitLabel("g", "small")).toBe("g");
  });
});

describe("toChosenAmount", () => {
  it("writes a stored amount in the chosen unit, exactly, for an input box", () => {
    expect(toChosenAmount("1300.000", "g", "large")).toBe("1.3");
    expect(toChosenAmount("1300.000", "g", "small")).toBe("1300");
    expect(toChosenAmount("0.001", "g", "large")).toBe("0.000001");
    expect(toChosenAmount("826.400", "ml", "small")).toBe("826.4");
    expect(toChosenAmount("12.000", "pcs", "large")).toBe("12");
  });

  it("goes back to the same stored amount when the form is saved unchanged", () => {
    for (const stored of ["1300.000", "0.001", "999.960", "15905.671", "7"]) {
      for (const choice of ["small", "large"] as const) {
        const back = toStoredAmount(toChosenAmount(stored, "g", choice), "g", choice);
        expect(back.ok && Number(back.value)).toBe(Number(stored));
      }
    }
  });
});
