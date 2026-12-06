import { describe, expect, it } from "vitest";

// The theme script runs in the browser before the page is painted. Here it runs
// against a pretend browser: a cookie string, a device setting that can change,
// and an <html> element whose "dark" class we can read.
import { parseThemeChoice, THEME_SCRIPT } from "../lib/theme";

function browser(cookie: string, deviceDark: boolean) {
  const classes = new Set<string>();
  const listeners: (() => void)[] = [];
  const device = { matches: deviceDark, addEventListener: (_: string, fn: () => void) => listeners.push(fn) };
  const window: { matchMedia: () => typeof device; miseApplyTheme?: () => void } = { matchMedia: () => device };
  const document = {
    cookie,
    documentElement: { classList: { toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)) } },
  };
  new Function("window", "document", THEME_SCRIPT)(window, document);
  return {
    dark: () => classes.has("dark"),
    deviceTurns: (dark: boolean) => {
      device.matches = dark;
      listeners.forEach((fn) => fn());
    },
    choose: (value: string) => {
      document.cookie = `mise_units=large; mise_theme=${value}`;
      window.miseApplyTheme?.();
    },
  };
}

describe("theme script", () => {
  it("follows the device when nothing was chosen", () => {
    expect(browser("", true).dark()).toBe(true);
    expect(browser("", false).dark()).toBe(false);
  });

  it("a chosen theme wins over the device", () => {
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
    b.choose("light"); // the Settings page saves a choice
    expect(b.dark()).toBe(false);
    b.deviceTurns(false);
    b.deviceTurns(true);
    expect(b.dark()).toBe(false);
  });

  it("applies a new choice at once (the Settings page calls it)", () => {
    const b = browser("", false);
    b.choose("dark");
    expect(b.dark()).toBe(true);
    b.choose("system");
    expect(b.dark()).toBe(false);
  });
});

describe("parseThemeChoice", () => {
  it("accepts the three choices and turns anything else into 'system'", () => {
    expect(parseThemeChoice("light")).toBe("light");
    expect(parseThemeChoice("dark")).toBe("dark");
    expect(parseThemeChoice("system")).toBe("system");
    expect(parseThemeChoice(undefined)).toBe("system");
    expect(parseThemeChoice("DARK")).toBe("system");
  });
});
