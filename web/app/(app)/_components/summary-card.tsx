import Link from "next/link";
import { Card } from "@/components/ui/card";
import { formatDayAndTime } from "@/lib/format";
import { getSummary, summaryPeriods } from "@/lib/queries/summaries";
import { FALLBACK_TEXT, periodLabel, pickSummary, SUMMARY_TABS, templateNext } from "@/lib/summary-choice";
import { GenerateSummary } from "./generate-summary";

// The "Sales summary" card at the top of the owner's dashboard (plan, section 2).
// Day: the newest day, written by itself after the evening upload.
// Week / Month: a finished week or month, written when the owner asks.
// Everything is read on the server; only the Generate button runs in the browser.
// The tabs and the list of periods are plain links (?summary=week&start=...).
export async function SummaryCard({
  businessId,
  kindParam,
  startParam,
}: {
  businessId: number;
  kindParam: string | string[] | undefined;
  startParam: string | string[] | undefined;
}) {
  const { kind, options, chosen } = pickSummary(await summaryPeriods(businessId), kindParam, startParam);
  const summary = chosen ? await getSummary(businessId, chosen.kind, chosen.start) : null;
  const showPicker = kind !== "day" && options.length > 1; // the pills already name the period
  // Read on the server only; the key itself never reaches the page, just yes or no.
  const next = summary?.source === "template" ? templateNext(Boolean(process.env.ANTHROPIC_API_KEY)) : null;

  return (
    <Card className="gap-4 px-5 py-5" aria-labelledby="summary-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="summary-title" className="font-semibold">Sales summary</h3>
        <nav aria-label="Summary period" className="inline-flex rounded-lg border p-1">
          {SUMMARY_TABS.map((tab) => (
            <Link
              key={tab.kind}
              href={`/?summary=${tab.kind}`}
              aria-current={tab.kind === kind ? "page" : undefined}
              scroll={false}
              className={
                "inline-flex min-h-9 items-center rounded-md px-3 text-sm " +
                (tab.kind === kind ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:text-foreground")
              }
            >
              {tab.label}
            </Link>
          ))}
        </nav>
      </div>

      {/* Weeks and months: which one. The newest is chosen when none is. */}
      {showPicker && (
        <nav aria-label={kind === "week" ? "Week" : "Month"} className="flex flex-wrap gap-2">
          {options.map((p) => (
            <Link
              key={p.start}
              href={`/?summary=${kind}&start=${p.start}`}
              aria-current={p.start === chosen?.start ? "page" : undefined}
              scroll={false}
              className={
                "inline-flex min-h-9 items-center rounded-full border px-3 text-sm " +
                (p.start === chosen?.start ? "border-primary font-semibold text-foreground" : "text-muted-foreground hover:text-foreground")
              }
            >
              {periodLabel(p)}
            </Link>
          ))}
        </nav>
      )}

      {chosen === null ? (
        <p className="text-muted-foreground">
          {kind === "day"
            ? "No sales uploaded yet."
            : `No finished ${kind} with sales yet. A ${kind} can be summarised once it is over.`}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {!showPicker && <p className="text-sm font-medium text-muted-foreground">{periodLabel(chosen)}</p>}
          {summary ? (
            <>
              {/* Plain text, never HTML: React escapes it, whatever it says. */}
              <p className="max-w-prose leading-relaxed whitespace-pre-line">{summary.summary_text}</p>
              <p className="text-sm text-muted-foreground">
                {summary.source === "llm"
                  ? `Written by Claude from the sales numbers, ${formatDayAndTime(summary.created_at)}. Every number was checked against the data.`
                  : `Written from a template, ${formatDayAndTime(summary.created_at)}, because ${FALLBACK_TEXT[summary.fallback_reason!]}.`}
              </p>
              {/* Without a key, trying again could only write the same template: the app
                  reads the key when it starts, so it needs the key and a restart first. */}
              {next === "add_key" && (
                <p className="text-sm text-muted-foreground">
                  To let Claude write it, add ANTHROPIC_API_KEY to web/.env.local and restart the app.
                </p>
              )}
              {next === "retry" && <GenerateSummary kind={chosen.kind} start={chosen.start} label="Try Claude again" />}
            </>
          ) : (
            <>
              <p className="text-muted-foreground">No summary for this {kind} yet.</p>
              <GenerateSummary kind={chosen.kind} start={chosen.start} label="Generate summary" />
            </>
          )}
        </div>
      )}
    </Card>
  );
}
