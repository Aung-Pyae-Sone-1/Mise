// How the app looks: light or dark, a colour theme, a text size and a font.
// Each is saved in a cookie in this browser, like the g/kg switch. They only
// change the look, never a decision, and never what a colour means.

export type ThemeChoice = "light" | "dark" | "system";
export const THEME_COOKIE = "mise_theme";

export const PALETTES = [
  { id: "basil", label: "Basil", hint: "Fresh green, the Mise colours", suits: "Any restaurant" },
  { id: "espresso", label: "Espresso", hint: "A latte: khaki white and milky coffee", suits: "Cafés, bakeries, brunch" },
  { id: "indigo", label: "Indigo", hint: "Deep sea blue", suits: "Seafood, sushi" },
  { id: "neon", label: "Neon", hint: "Red and black, neon glow", suits: "Bars, nightlife" },
] as const;
export type Palette = (typeof PALETTES)[number]["id"];

// Five steps from 100% to 125% (globals.css). The ids of the first version
// (standard, large, larger) keep their sizes, so saved choices still mean the same.
export const TEXT_SIZES = [
  { id: "standard", label: "Standard", percent: 100 },
  { id: "medium", label: "A little larger", percent: 106.25 },
  { id: "large", label: "Large", percent: 112.5 },
  { id: "big", label: "Larger", percent: 118.75 },
  { id: "larger", label: "Extra large", percent: 125 },
] as const;
export type TextSize = (typeof TEXT_SIZES)[number]["id"];

// short: the name on the Settings button. cssVar: the variable next/font gives
// each font (app/layout.tsx).
export const FONTS = [
  { id: "plex", label: "IBM Plex Sans", short: "Plex", hint: "Clean and modern", cssVar: "--font-plex" },
  { id: "nunito", label: "Nunito", short: "Nunito", hint: "Rounded and friendly", cssVar: "--font-nunito" },
  { id: "elegant", label: "Elegant", short: "Elegant", hint: "Serif headings, Plex for the rest", cssVar: "--font-playfair" },
  { id: "atkinson", label: "Atkinson Hyperlegible", short: "Atkinson", hint: "Made to be easy to read", cssVar: "--font-atkinson" },
] as const;
export type FontChoice = (typeof FONTS)[number]["id"];

export const APPEARANCE_COOKIES = { palette: "mise_palette", text: "mise_text", font: "mise_font" } as const;

export type Appearance = { mode: ThemeChoice; palette: Palette; text: TextSize; font: FontChoice };
export const DEFAULT_APPEARANCE: Appearance = { mode: "system", palette: "basil", text: "standard", font: "plex" };

function pick<T extends string>(value: string | undefined, allowed: readonly { id: T }[], fallback: T): T {
  return allowed.some((a) => a.id === value) ? (value as T) : fallback; // anything else: the default
}

export function parseThemeChoice(value: string | undefined): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system"; // anything else: follow the device
}

export function parseAppearance(read: (cookie: string) => string | undefined): Appearance {
  return {
    mode: parseThemeChoice(read(THEME_COOKIE)),
    palette: pick(read(APPEARANCE_COOKIES.palette), PALETTES, DEFAULT_APPEARANCE.palette),
    text: pick(read(APPEARANCE_COOKIES.text), TEXT_SIZES, DEFAULT_APPEARANCE.text),
    font: pick(read(APPEARANCE_COOKIES.font), FONTS, DEFAULT_APPEARANCE.font),
  };
}

const ids = (list: readonly { id: string }[]) => JSON.stringify(list.map((x) => x.id));

// Runs in <head> before the page is painted (see app/layout.tsx), so the page
// never flashes in the wrong colours or size first. It reads the cookies itself,
// in the browser: if the server read them, the static pages (About, Login)
// would have to be rendered again for every visit. Plain old JavaScript, as it
// runs unbundled. Only listed values are used, so a broken cookie means "default".
// - "system" follows the device, and keeps following it if it changes (at night).
// - window.miseApplyTheme lets the Settings page apply a new choice at once.
export const THEME_SCRIPT = `(function () {
  try {
    var device = window.matchMedia("(prefers-color-scheme: dark)");
    var read = function (name, allowed, fallback) {
      var m = document.cookie.match(new RegExp("(?:^|;\\\\s*)" + name + "=([a-z]+)(?:;|$)"));
      return m && allowed.indexOf(m[1]) >= 0 ? m[1] : fallback;
    };
    var apply = function () {
      var html = document.documentElement;
      var mode = read("${THEME_COOKIE}", ["light", "dark", "system"], "system");
      html.classList.toggle("dark", mode === "dark" || (mode === "system" && device.matches));
      html.setAttribute("data-palette", read("${APPEARANCE_COOKIES.palette}", ${ids(PALETTES)}, "${DEFAULT_APPEARANCE.palette}"));
      html.setAttribute("data-text", read("${APPEARANCE_COOKIES.text}", ${ids(TEXT_SIZES)}, "${DEFAULT_APPEARANCE.text}"));
      html.setAttribute("data-font", read("${APPEARANCE_COOKIES.font}", ${ids(FONTS)}, "${DEFAULT_APPEARANCE.font}"));
    };
    apply();
    device.addEventListener("change", apply);
    window.miseApplyTheme = apply;
  } catch (e) {}
})();`;

declare global {
  interface Window {
    miseApplyTheme?: () => void;
  }
}
