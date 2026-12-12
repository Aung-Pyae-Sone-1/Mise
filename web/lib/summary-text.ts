import { formatBaht, formatBusinessDay, formatCount, formatMonth, withSign } from "@/lib/format";
import type { SummaryKind, SummaryNumbers } from "@/lib/queries/summaries";

// The words of a sales summary. The numbers come finished from SQL
// (lib/queries/summaries.ts); this file only FORMATS them, never calculates.
//
// 1. summaryFacts():    the numbers as text, exactly what Claude will be sent
// 2. templateSummary(): the same facts in a fixed sentence pattern, used when
//                       Claude is not used
// 3. checkNumbers():    every number in a text must come from the facts

export type SummaryFacts = {
  kind: SummaryKind;
  period: string; // "Friday 28 November 2026", "November 2026", ...
  days_with_sales: string; // "28 of 31 days"
  sales: string; // "฿72,200"
  servings: string; // "241"
  average_per_day: string | null; // months only
  compared_with: {
    period: string;
    sales: string;
    servings: string;
    average_per_day: string | null; // months only
    change: string; // "-20.3%", per day for months
  } | null;
  no_comparison_because: string | null;
  best_sellers: { dish: string; sales: string; servings: string }[];
  slowest_sellers: { dish: string; servings: string }[];
  biggest_drops: { dish: string; servings_before: string; servings_now: string; change: string }[];
};

function periodName(kind: SummaryKind, start: string, end: string): string {
  if (kind === "day") return formatBusinessDay(start);
  if (kind === "week") return `the week of ${formatBusinessDay(start)} to ${formatBusinessDay(end)}`;
  return formatMonth(start);
}

const percent = (value: string) => withSign(`${value}%`);

export function summaryFacts(n: SummaryNumbers): SummaryFacts {
  const month = n.kind === "month";
  const earlier = periodName(n.kind, n.earlier_start, n.earlier_end);

  let noComparison: string | null = null;
  if (n.change_percent === null) {
    if (n.days_with_sales < n.days) noComparison = "this period has days without sales";
    else if (n.earlier_days_with_sales < n.earlier_days) noComparison = `sales for ${earlier} are missing`;
    else noComparison = `there were no sales in ${earlier}`;
  }

  return {
    kind: n.kind,
    period: periodName(n.kind, n.start, n.end),
    days_with_sales: `${n.days_with_sales} of ${n.days} ${n.days === 1 ? "day" : "days"}`,
    sales: formatBaht(n.sales),
    servings: formatCount(n.servings),
    average_per_day: month ? formatBaht(n.average_per_day) : null,
    compared_with: n.change_percent === null ? null : {
      period: earlier,
      sales: formatBaht(n.earlier_sales),
      servings: formatCount(n.earlier_servings),
      average_per_day: month ? formatBaht(n.earlier_average_per_day) : null,
      change: percent(n.change_percent),
    },
    no_comparison_because: noComparison,
    best_sellers: n.best.map((d) => ({ dish: d.name, sales: formatBaht(d.sales), servings: formatCount(d.servings) })),
    slowest_sellers: n.slowest.map((d) => ({ dish: d.name, servings: formatCount(d.servings) })),
    biggest_drops: n.drops.map((d) => ({
      dish: d.name,
      servings_before: formatCount(d.earlier_servings),
      servings_now: formatCount(d.servings),
      change: percent(d.change_percent),
    })),
  };
}

const servingsWord = (count: string) => (count === "1" ? "serving" : "servings");

// "a, b and c"
function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;
}

// The same facts in a fixed sentence pattern. Used when Claude is not used.
export function templateSummary(f: SummaryFacts): string {
  const sentences: string[] = [];
  const month = f.kind === "month";
  const opening = f.kind === "day" ? `Sales on ${f.period}` : `Sales in ${f.period}`;

  let first = `${opening}: ${f.sales} from ${f.servings} ${servingsWord(f.servings)}`;
  if (f.kind !== "day") first += `, with sales on ${f.days_with_sales}`;
  if (month && f.average_per_day) first += `, an average of ${f.average_per_day} a day`;
  sentences.push(`${first}.`);

  if (f.compared_with) {
    const c = f.compared_with;
    sentences.push(month
      ? `That is ${c.change} a day compared with ${c.period} (${c.average_per_day} a day).`
      : `That is ${c.change} compared with ${c.period} (${c.sales}).`);
  } else if (f.no_comparison_because) {
    sentences.push(`No comparison: ${f.no_comparison_because}.`);
  }

  if (f.best_sellers.length > 0) {
    sentences.push(`Best sellers: ${list(f.best_sellers.map((d) => `${d.dish} (${d.sales})`))}.`);
  }
  if (f.slowest_sellers.length > 0) {
    sentences.push(`Slowest: ${list(f.slowest_sellers.map((d) => `${d.dish} (${d.servings} ${servingsWord(d.servings)})`))}.`);
  }
  if (f.biggest_drops.length > 0) {
    const perDay = month ? " a day" : "";
    sentences.push(`Biggest drops: ${list(f.biggest_drops.map(
      (d) => `${d.dish}, ${d.servings_before} to ${d.servings_now} servings (${d.change}${perDay})`,
    ))}.`);
  }
  return sentences.join(" ");
}

// ---- the number check ---------------------------------------------------------

// A number as it is written: an optional ฿, the digits (with commas and a
// decimal point), an optional %. The sign is ignored on purpose: "fell 20.3%"
// and "-20.3%" say the same thing.
const NUMBER = /(฿?)(\d[\d,]*(?:\.\d+)?)(%?)/g;

// "48,250.00" -> "48250", "6.30" -> "6.3": the same number written two ways
// counts as the same number.
function canonical(digits: string): string {
  let text = digits.replace(/,/g, "");
  if (text.includes(".")) text = text.replace(/0+$/, "").replace(/\.$/, "");
  return text.replace(/^0+(?=\d)/, "");
}

function numbersIn(text: string) {
  return [...text.matchAll(NUMBER)].map((m) => ({
    written: m[0],
    value: canonical(m[2]),
    money: m[1] === "฿",
    percent: m[3] === "%",
  }));
}

function textsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(textsIn);
  if (value && typeof value === "object") return Object.values(value).flatMap(textsIn);
  return [];
}

// Small plain counts ("the top 3", "2 dishes") may be written without being in
// the facts, but never as money or a percentage.
const SMALL_COUNT_MAX = 10;

export type NumberCheck = { ok: boolean; unknown: string[] };

// Every number in the text must appear somewhere in the facts. Anything else
// was made up or calculated, so the text must not be used.
export function checkNumbers(text: string, facts: SummaryFacts): NumberCheck {
  const allowed = new Set(textsIn(facts).flatMap((t) => numbersIn(t).map((n) => n.value)));
  const unknown = numbersIn(text)
    .filter((n) => {
      if (allowed.has(n.value)) return false;
      const small = !n.money && !n.percent && /^\d+$/.test(n.value) && Number(n.value) <= SMALL_COUNT_MAX;
      return !small;
    })
    .map((n) => n.written);
  return { ok: unknown.length === 0, unknown };
}
