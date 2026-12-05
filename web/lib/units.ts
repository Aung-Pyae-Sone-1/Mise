// Amounts on screen, in the unit the person chose with the switch in the top bar.
// The database always stores g, ml or pcs; this only changes what is SHOWN, and
// only in the frontend. Nothing here is ever sent back to the server.

export type Unit = "g" | "ml" | "pcs";

// "small" = g and ml (as stored). "large" = kg and L. Pieces never change.
export type UnitChoice = "small" | "large";
export const DEFAULT_UNIT_CHOICE: UnitChoice = "small";
export const UNIT_COOKIE = "mise_units";

// Anything other than the two known values (an old or edited cookie) means the default.
export function parseUnitChoice(value: string | undefined): UnitChoice {
  return value === "large" || value === "small" ? value : DEFAULT_UNIT_CHOICE;
}

const LARGE = { g: "kg", ml: "L" } as const;
const THOUSAND = BigInt(1000);
const ZERO = BigInt(0);

// "15905.671" g -> "15,905.671 g", or "15.905 kg" when large is chosen.
// Whole numbers have no decimals ("10 kg"); anything else shows exactly 3
// decimals, CUT OFF, never rounded: 999.960 g -> "0.999 kg", never "1.000 kg".
//
// The maths uses whole numbers of thousandths (BigInt), never JavaScript decimals:
// 0.1 + 0.2 is 0.30000000000000004 in JavaScript, and an amount on screen must be exact.
export function formatQuantity(qty: string, unit: Unit, choice: UnitChoice): string {
  let thousandths = toThousandths(qty);
  let label: string = unit;
  if (choice === "large" && unit !== "pcs") {
    thousandths = thousandths / THOUSAND; // BigInt division cuts off, toward zero
    label = LARGE[unit];
  }
  return `${writeThousandths(thousandths)} ${label}`;
}

// "15905.671" -> 15905671 thousandths. Digits after the 3rd decimal are cut off.
function toThousandths(qty: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(qty.trim());
  if (!match) throw new Error(`Not an amount: ${qty}`);
  const [, sign, whole, decimals = ""] = match;
  const value = BigInt(whole) * THOUSAND + BigInt(decimals.slice(0, 3).padEnd(3, "0"));
  return sign === "-" ? -value : value;
}

// 15905671 -> "15,905.671"; 10000000 -> "10,000"; -180 -> "-0.180".
function writeThousandths(thousandths: bigint): string {
  const negative = thousandths < ZERO;
  const size = negative ? -thousandths : thousandths;
  const whole = (size / THOUSAND).toLocaleString("en-US");
  const rest = size % THOUSAND;
  const decimals = rest === ZERO ? "" : "." + rest.toString().padStart(3, "0");
  return `${negative ? "-" : ""}${whole}${decimals}`;
}
