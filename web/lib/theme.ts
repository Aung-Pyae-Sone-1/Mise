// Light, dark, or follow the device. Saved in a cookie in this browser, like
// the g/kg switch. It only changes colours, never a decision.

export type ThemeChoice = "light" | "dark" | "system";
export const THEME_COOKIE = "mise_theme";

export function parseThemeChoice(value: string | undefined): ThemeChoice {
  return value === "light" || value === "dark" ? value : "system"; // anything else: follow the device
}

// Runs in <head> before the page is painted (see app/layout.tsx), so a dark
// page never flashes white first. It reads the cookie itself, in the browser:
// if the server read it, the static pages (About, Login) would have to be
// rendered again for every visit. Plain old JavaScript, as it runs unbundled.
// - "system" follows the device, and keeps following it if it changes (at night).
// - window.miseApplyTheme lets the Settings page apply a new choice at once.
export const THEME_SCRIPT = `(function () {
  try {
    var device = window.matchMedia("(prefers-color-scheme: dark)");
    var apply = function () {
      var m = document.cookie.match(/(?:^|;\\s*)${THEME_COOKIE}=(light|dark|system)(?:;|$)/);
      var choice = m ? m[1] : "system";
      var dark = choice === "dark" || (choice === "system" && device.matches);
      document.documentElement.classList.toggle("dark", dark);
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
