import { cookies } from "next/headers";
import { parseAppearance, type Appearance } from "@/lib/theme";

// What this browser chose on the Settings page. Read on the server only to show
// the right choices as selected; the look itself is set by the script in
// app/layout.tsx, before the page is painted.
export async function getAppearance(): Promise<Appearance> {
  const jar = await cookies();
  return parseAppearance((name) => jar.get(name)?.value);
}
