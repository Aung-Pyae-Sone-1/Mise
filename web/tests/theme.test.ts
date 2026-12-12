import { describe, expect, it } from "vitest";

// The appearance script runs in the browser before the page is painted. Here it
// runs against a pretend browser: a cookie string, a device setting that can
// change, and an <html> element whose class and attributes we can read.
import { DEFAULT_APPEARANCE, parseAppearance, parseThemeChoice, THEME_SCRIPT } from "../lib/theme";

function browser(cookie: string, deviceDark: boolean) {
  const classes = new Set<string>();
  const attrs = new Map<string, string>();
  const listeners: (() => void)[] = [];
  const device = { matches: deviceDark, addEventListener: (_: string, fn: () => void) => listeners.push(fn) };
  const window: { matchMedia: () => typeof device; miseApplyTheme?: () => void } = { matchMedia: () => device };
  const document = {
    cookie,
    documentElement: {
      classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) },
      setAttribute: (name: string, value: string) => attrs.set(name, value),
    },
  };
  new Function("window", "document", THEME_SCRIPT)(window, document);
  return {
    dark: () => classes.has("dark"),
    attr: (name: string) => attrs.get(name),
    deviceTurns: (dark: boolean) => {
      device.matches = dark;
      listeners.forEach((fn) => fn());
    },
    setCookies: (value: string) => {
      document.cookie = value;
      window.miseApplyTheme?.();
    },
  };
}

describe("light or dark", () => {
  it("follows the device when nothing was chosen", () => {
    expect(browser("", true).dark()).toBe(true);
    expect(browser("", false).dark()).toBe(false);
  });

  it("a chosen mode wins over the device", () => {
    expect(browser("mise_theme=light", true).dark()).toBe(false);
    expect(browser("mise_theme=dark", false).dark()).toBe(true);
  });

  it("finds its cookie among others, and not inside another cookie's name", () => {
    expect(browser("mise_units=large; mise_theme=dark; other=1", false).dark()).toBe(true);
    expect(browser("not_mise_theme=dark", false).dark()).toBe(false);
  });

  it("treats a broken value as 'follow the device'", () => {
    expect(browser("mise_theme=purple", true).dark()).toBe(true);
    expect(browser("mise_theme=darker", false).dark()).toBe(false);
  });

  it("keeps following the device when it switches, but only while on 'system'", () => {
    const b = browser("mise_theme=system", false);
    b.deviceTurns(true);
    expect(b.dark()).toBe(true);
    b.setCookies("mise_theme=light"); // the Settings page saves a choice
    expect(b.dark()).toBe(false);
    b.deviceTurns(false);
    b.deviceTurns(true);
    expect(b.dark()).toBe(false);
  });
});

describe("colour theme, text size and font", () => {
  it("uses the defaults when nothing was chosen", () => {
    const b = browser("", false);
    expect([b.attr("data-palette"), b.attr("data-text"), b.attr("data-font")]).toEqual(["basil", "standard", "plex"]);
  });

  it("applies the saved choices", () => {
    const b = browser("mise_palette=neon; mise_text=larger; mise_font=elegant; mise_theme=dark", false);
    expect([b.dark(), b.attr("data-palette"), b.attr("data-text"), b.attr("data-font")]).toEqual([true, "neon", "larger", "elegant"]);
  });

  it("ignores values that are not on the list, so a broken cookie means 'default'", () => {
    const b = browser('mise_palette=pink; mise_text=huge; mise_font="><script>', false);
    expect([b.attr("data-palette"), b.attr("data-text"), b.attr("data-font")]).toEqual(["basil", "standard", "plex"]);
    expect(browser("x_mise_palette=neon", false).attr("data-palette")).toBe("basil");
  });

  it("applies a new choice at once (the Settings page calls it)", () => {
    const b = browser("", false);
    b.setCookies("mise_palette=espresso; mise_font=nunito");
    expect([b.attr("data-palette"), b.attr("data-font"), b.attr("data-text")]).toEqual(["espresso", "nunito", "standard"]);
    b.setCookies("mise_palette=basil; mise_font=plex"); // "Back to the Mise look"
    expect([b.attr("data-palette"), b.attr("data-font")]).toEqual(["basil", "plex"]);
  });
});

describe("reading the choices on the server", () => {
  const read = (cookies: Record<string, string>) => parseAppearance((name) => cookies[name]);

  it("reads all four, and falls back to the defaults", () => {
    expect(read({})).toEqual(DEFAULT_APPEARANCE);
    expect(read({ mise_theme: "dark", mise_palette: "indigo", mise_text: "large", mise_font: "atkinson" })).toEqual({
      mode: "dark",
      palette: "indigo",
      text: "large",
      font: "atkinson",
    });
    expect(read({ mise_palette: "INDIGO", mise_text: "", mise_font: "comic" })).toEqual(DEFAULT_APPEARANCE);
  });

  it("parseThemeChoice accepts the three modes and turns anything else into 'system'", () => {
    expect(parseThemeChoice("light")).toBe("light");
    expect(parseThemeChoice("dark")).toBe("dark");
    expect(parseThemeChoice("system")).toBe("system");
    expect(parseThemeChoice(undefined)).toBe("system");
    expect(parseThemeChoice("DARK")).toBe("system");
  });
});
