import { formatBusinessDay, formatMonth, formatShortDate } from "@/lib/format";
import type { FallbackReason, SummaryKind, SummaryPeriod } from "@/lib/queries/summaries";

// Which summary the dashboard card shows, from the address bar:
// "/?summary=week&start=2026-11-16". Plain rules, kept apart from the page so
// they can be tested on their own. Anything unknown falls back to something
// valid: a hand-typed address can only ever pick a period the owner may see.

export const SUMMARY_TABS: { kind: SummaryKind; label: string }[] = [
  { kind: "day", label: "Day" },
  { kind: "week", label: "Week" },
  { kind: "month", label: "Month" },
];

export type SummaryChoice = {
  kind: SummaryKind;
  options: SummaryPeriod[]; // the periods of this kind, newest first
  chosen: SummaryPeriod | null; // null: no period of this kind yet
};

export function pickSummary(
  periods: SummaryPeriod[],
  kindParam: string | string[] | undefined,
  startParam: string | string[] | undefined,
): SummaryChoice {
  const kind = SUMMARY_TABS.find((t) => t.kind === kindParam)?.kind ?? "day";
  const options = periods.filter((p) => p.kind === kind);
  const chosen = options.find((p) => p.start === startParam) ?? options[0] ?? null;
  return { kind, options, chosen };
}

// "Saturday 28 November 2026", "16 Nov to 22 Nov", "November 2026".
export function periodLabel(period: SummaryPeriod): string {
  if (period.kind === "day") return formatBusinessDay(period.start);
  if (period.kind === "week") return `${formatShortDate(period.start)} to ${formatShortDate(period.end)}`;
  return formatMonth(period.start);
}

// Under a template summary: offer "Try Claude again", or say a key is needed.
// It depends on whether a key is set NOW (the app reads it when it starts):
// a summary written before the key was added must still be retryable after.
export function templateNext(keySet: boolean): "retry" | "add_key" {
  return keySet ? "retry" : "add_key";
}

// Why the template wrote a summary, in the owner's words.
export const FALLBACK_TEXT: Record<FallbackReason, string> = {
  no_api_key: "no Claude API key is set",
  daily_limit: "today's Claude summaries are used up",
  api_error: "Claude could not be reached",
  number_check: "Claude's text used a number that is not in the sales data",
};
