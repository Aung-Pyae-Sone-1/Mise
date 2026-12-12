import { askClaude } from "@/lib/llm";
import {
  bookClaudeCall, getSummary, saveSummary, summaryNumbers, summaryPeriods,
  type FallbackReason, type NewSummary, type SavedSummary, type SummaryPeriod,
} from "@/lib/queries/summaries";
import { checkNumbers, summaryFacts, templateSummary, type SummaryFacts } from "@/lib/summary-text";

// Writing one sales summary, from numbers to saved text (plan, section 2):
// 1. SQL works out the numbers; they are formatted into facts.
// 2. Claude writes the words, if there is a key and today's limit allows it.
// 3. The number check: every number in Claude's text must be in the facts.
// 4. Otherwise the template writes the same facts.
// 5. Saved, unless the sales changed while it was being written.

export type WriteResult =
  | { status: "written"; summary: SavedSummary }
  | { status: "kept"; summary: SavedSummary } // Claude's summary existed already: no new call
  | { status: "sales_changed" }; // nothing saved; try again

function fromTemplate(facts: SummaryFacts, reason: FallbackReason): NewSummary {
  return { text: templateSummary(facts), source: "template", model: null, fallbackReason: reason, facts };
}

async function compose(businessId: number, facts: SummaryFacts): Promise<NewSummary> {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) return fromTemplate(facts, "no_api_key"); // no key, no call, nothing booked
  if (!(await bookClaudeCall(businessId))) return fromTemplate(facts, "daily_limit");

  const answer = await askClaude(facts, apiKey);
  if (!answer.ok) return fromTemplate(facts, "api_error");

  const check = checkNumbers(answer.text, facts);
  if (!check.ok) {
    console.error("Claude's summary used numbers that are not in the facts:", check.unknown.join(", "));
    return fromTemplate(facts, "number_check");
  }
  return { text: answer.text, source: "llm", model: answer.model, fallbackReason: null, facts };
}

export async function writeSummary(businessId: number, period: SummaryPeriod): Promise<WriteResult> {
  // Claude's text is written once and kept: a second press never costs a call.
  // A template may be tried again (the key may be set now, or Claude may be back).
  const existing = await getSummary(businessId, period.kind, period.start);
  if (existing?.source === "llm") return { status: "kept", summary: existing };

  const numbers = await summaryNumbers(businessId, period);
  const facts = summaryFacts(numbers);
  const summary = await compose(businessId, facts);

  const saved = await saveSummary(businessId, period, numbers, summary);
  if (saved === null) return { status: "sales_changed" };
  return { status: saved.written ? "written" : "kept", summary: saved.summary };
}

// After an import or a replace: if the file covers the newest day with sales,
// write that day's summary. Older days (a backfill) get none.
// A failure here is logged and never fails the upload: the sales are already
// saved, and the owner can press Generate summary later.
export async function writeNewestDaySummary(
  businessId: number,
  upload: { period_start: string; period_end: string },
): Promise<void> {
  try {
    const day = (await summaryPeriods(businessId)).find((p) => p.kind === "day");
    if (!day || day.start < upload.period_start || day.start > upload.period_end) return;
    await writeSummary(businessId, day);
  } catch (err) {
    console.error("Writing the day summary failed:", err);
  }
}
