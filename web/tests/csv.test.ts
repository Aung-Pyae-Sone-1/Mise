import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { CsvError, parseCsv } from "../lib/csv";

describe("parseCsv", () => {
  it("reads plain rows", () => {
    expect(parseCsv("a,b,c\n1,2,3")).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
  });

  it("keeps commas inside quotes", () => {
    expect(parseCsv('date,item_name,quantity\n2026-11-29,"House Red, glass",31\n')).toEqual([
      ["date", "item_name", "quantity"],
      ["2026-11-29", "House Red, glass", "31"],
    ]);
  });

  it('turns "" inside quotes into one quote', () => {
    expect(parseCsv('"Chef ""Toni"" pasta",2')).toEqual([['Chef "Toni" pasta', "2"]]);
  });

  it("allows a line break inside quotes", () => {
    expect(parseCsv('"two\nlines",1')).toEqual([["two\nlines", "1"]]);
  });

  it("reads Windows line endings, a BOM, empty lines and no final line break", () => {
    expect(parseCsv("﻿a,b\r\n\r\n1,2\r\n\n3,4")).toEqual([["a", "b"], ["1", "2"], ["3", "4"]]);
  });

  it("keeps empty fields", () => {
    expect(parseCsv('a,,""\n,b,')).toEqual([["a", "", ""], ["", "b", ""]]);
  });

  it("returns nothing for an empty file", () => {
    expect(parseCsv("")).toEqual([]);
    expect(parseCsv("\n\r\n")).toEqual([]);
  });

  it("refuses broken quoting, and says which row", () => {
    expect(() => parseCsv('a,b\n"never closed,1')).toThrow(CsvError);
    expect(() => parseCsv('a,b\n"never closed,1')).toThrow("Row 2");
    expect(() => parseCsv('ab"c,1')).toThrow("a quote in the middle of a field");
    expect(() => parseCsv('"ab"c,1')).toThrow("text after a closing quote");
  });

  it("reads the sample file the generator writes", () => {
    const rows = parseCsv(readFileSync(new URL("../../data/sample_sales.csv", import.meta.url), "utf8"));
    expect(rows[0]).toEqual(["date", "item_name", "quantity"]);
    expect(rows).toHaveLength(12);
    expect(rows.map((r) => r[1])).toContain("House Red, glass");
    expect(rows.every((r) => r.length === 3)).toBe(true);
  });
});
