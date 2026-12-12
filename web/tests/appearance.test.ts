import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Reads the real stylesheet (app/globals.css) and checks every colour theme in
// light and dark mode, the way the browser's cascade combines them:
// - every theme on the Settings list has a light and a dark block, and back;
// - no theme redefines a colour that carries a meaning (urgent red, warning amber,
//   the waste chart's two series), so red always means urgent;
// - every text colour is readable on its background (WCAG AA: 4.5:1).
import { PALETTES, TEXT_SIZES } from "../lib/theme";

const css = readFileSync(join(__dirname, "../app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");

// Every "selectors { declarations }" block without nested blocks inside.
const blocks = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
  selectors: m[1].split(",").map((s) => s.trim()),
  vars: Object.fromEntries([...m[2].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((d) => [d[1], d[2].trim()])),
}));
const blockWith = (selector: string) => blocks.find((b) => b.selectors.includes(selector));

const MEANING = ["--destructive", "--warning", "--warning-soft", "--warning-foreground", "--warning-border", "--chart-1", "--chart-2"];

// The colour roles in the order the cascade applies them.
function tokens(palette: string, mode: "light" | "dark"): Record<string, string> {
  const layers =
    mode === "light"
      ? [blockWith(":root"), blockWith(`[data-palette="${palette}"]`)]
      : [blockWith(":root"), blockWith(".dark"), blockWith(`[data-palette="${palette}"]`), blockWith(`.dark[data-palette="${palette}"]`)];
  return Object.assign({}, ...layers.map((b) => b?.vars ?? {}));
}

// Colour maths: oklch or #hex -> relative luminance (WCAG).
function luminance(value: string): number {
  let rgb: number[];
  const hex = value.match(/^#([0-9a-f]{6})$/i);
  const ok = value.match(/^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (hex) {
    rgb = [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  } else if (ok) {
    const [L, C, H] = ok.slice(1).map(Number);
    const a = C * Math.cos((H * Math.PI) / 180);
    const b = C * Math.sin((H * Math.PI) / 180);
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
    const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
    const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
    rgb = [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
    ].map((c) => Math.min(1, Math.max(0, c)));
  } else {
    throw new Error(`cannot read colour ${value}`);
  }
  return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// [text, background, at least]
const PAIRS: [string, string, number][] = [
  ["--foreground", "--background", 4.5],
  ["--foreground", "--card", 4.5],
  ["--foreground", "--muted", 4.5],
  ["--muted-foreground", "--background", 4.5],
  ["--muted-foreground", "--card", 4.5],
  ["--muted-foreground", "--muted", 4.5],
  ["--primary-foreground", "--primary", 4.5], // button text
  ["--primary", "--card", 4.5], // links and "Saved." messages
  ["--primary", "--background", 4.5],
  ["--bar-foreground", "--bar", 7], // nav links are drawn at 75%, so leave room
  ["--destructive", "--card", 4.5], // error messages, on every theme's backgrounds
  ["--destructive", "--background", 4.5],
  ["--warning-foreground", "--warning", 4.5],
  ["--warning-foreground", "--warning-soft", 4.5],
  ["--chart-3", "--card", 3], // sales bars: a shape, so 3:1
];

const ids: string[] = PALETTES.map((p) => p.id);

describe("colour themes", () => {
  it("every theme on the Settings list has a light and a dark block in the stylesheet, and back", () => {
    for (const id of ids) {
      expect(blockWith(`[data-palette="${id}"]`), `${id} light`).toBeDefined();
      expect(blockWith(`.dark[data-palette="${id}"]`), `${id} dark`).toBeDefined();
      expect(blockWith(`.dark [data-palette="${id}"]`), `${id} dark preview`).toBeDefined(); // the swatch on Settings
    }
    const inCss = new Set(css.match(/data-palette="([a-z]+)"/g)?.map((m) => m.slice(14, -1)));
    expect([...inCss].sort()).toEqual([...ids].sort());
  });

  it("no theme changes a colour that carries a meaning", () => {
    for (const id of ids.filter((x) => x !== "basil")) {
      for (const sel of [`[data-palette="${id}"]`, `.dark[data-palette="${id}"]`]) {
        const defined = Object.keys(blockWith(sel)!.vars);
        expect(defined.filter((v) => MEANING.includes(v)), sel).toEqual([]);
      }
    }
  });

  it("every theme sets the same colour roles in light and dark", () => {
    const roles = Object.keys(blockWith('[data-palette="espresso"]')!.vars).sort();
    for (const id of ids.filter((x) => x !== "basil")) {
      expect(Object.keys(blockWith(`[data-palette="${id}"]`)!.vars).sort(), `${id} light`).toEqual(roles);
      expect(Object.keys(blockWith(`.dark[data-palette="${id}"]`)!.vars).sort(), `${id} dark`).toEqual(roles);
    }
  });

  for (const id of ids) {
    for (const mode of ["light", "dark"] as const) {
      it(`${id}, ${mode}: every text is readable on its background`, () => {
        const t = tokens(id, mode);
        const failures = PAIRS.filter(([a, b, need]) => contrast(t[a], t[b]) < need).map(
          ([a, b, need]) => `${a} on ${b}: ${contrast(t[a], t[b]).toFixed(2)} < ${need}`,
        );
        expect(failures).toEqual([]);
      });
    }
  }

  it("every text size on the slider has its rule in the stylesheet, growing step by step from 100% to 125%", () => {
    const percents = TEXT_SIZES.map((t) => {
      // "standard" needs no rule: it is the browser's own size, 100%.
      const rule = new RegExp(`html\\[data-text="${t.id}"\\]\\s*\\{\\s*font-size:\\s*([\\d.]+)%`).exec(css);
      const percent = rule ? Number(rule[1]) : 100;
      expect(percent, t.id).toBe(t.percent); // the stylesheet and the slider say the same size
      return percent;
    });
    expect(percents[0]).toBe(100);
    expect(percents.at(-1)).toBe(125);
    expect(percents.every((p, i) => i === 0 || p > percents[i - 1])).toBe(true);
  });

  it("the contrast maths matches known values", () => {
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("oklch(1 0 0)", "oklch(0 0 0)")).toBeCloseTo(21, 2);
    expect(contrast("#767676", "#ffffff")).toBeCloseTo(4.54, 2); // the classic "just passes AA" grey
  });
});
