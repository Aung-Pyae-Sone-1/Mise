import { cookies } from "next/headers";
import { parseThemeChoice, THEME_COOKIE, type ThemeChoice } from "@/lib/theme";

// Which colours did this browser choose on the Settings page? Read on the server
// only to show the right choice as selected; the colours themselves are set by
// the script in app/layout.tsx.
export async function getThemeChoice(): Promise<ThemeChoice> {
  return parseThemeChoice((await cookies()).get(THEME_COOKIE)?.value);
}
