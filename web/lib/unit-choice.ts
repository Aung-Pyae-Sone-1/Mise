import { cookies } from "next/headers";
import { parseUnitChoice, UNIT_COOKIE, type UnitChoice } from "@/lib/units";

// Which unit did this browser choose with the switch in the top bar?
// Read from a cookie the switch sets. It is a display setting only: it is never
// used for a decision, so a hand-edited cookie can only change how amounts look.
export async function getUnitChoice(): Promise<UnitChoice> {
  return parseUnitChoice((await cookies()).get(UNIT_COOKIE)?.value);
}
