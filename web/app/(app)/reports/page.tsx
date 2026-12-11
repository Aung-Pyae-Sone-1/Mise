import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { PeriodSwitch, periodText } from "@/components/period-switch";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { capitalise, formatBaht, formatSignedBaht, withSign } from "@/lib/format";
import { parsePeriodDays } from "@/lib/period";
import { reportPeriod } from "@/lib/queries/periods";
import { getWasteReport, type WasteLine } from "@/lib/queries/waste";
import { getUnitChoice } from "@/lib/unit-choice";
import { formatQuantity, type UnitChoice } from "@/lib/units";
import { ReportTabs } from "./_components/report-tabs";
import { WasteChart } from "./_components/waste-chart";

export const metadata: Metadata = { title: "Waste report" };
export const instant = false;

// /reports: the waste report (feature 8), owner only. Two categories that are
// never added together (plan, section 2):
//   Waste    = stock thrown away + stock lost: recorded facts.
//   Over-use = actual use - expected use: raw numbers, net total.
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const user = await requirePageUser("viewReports"); // staff are sent to the home page
  const days = parsePeriodDays((await searchParams).days);
  const [period, units] = await Promise.all([reportPeriod(user.businessId, days), getUnitChoice()]);
  const report = period ? await getWasteReport(user.businessId, period) : null;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
      <ReportTabs current="/reports" />
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">Waste report</h1>
          <p className="text-muted-foreground">
            {period
              ? `Last ${days} days: ${periodText(period)}, up to the last day with uploaded sales.`
              : "No sales uploaded yet, so there is no period to report on."}
          </p>
        </div>
        <PeriodSwitch href="/reports" current={days} />
      </header>

      {report && (
        <>
          {report.missing_cost.length > 0 && (
            <p className="rounded-lg border border-warning-border bg-warning-soft px-4 py-3 text-warning-foreground">
              No cost per unit for {report.missing_cost.map(capitalise).join(", ")}. Their amounts are shown, but they are left
              out of the baht totals. Set a cost on the <Link href="/inventory" className="underline">Inventory</Link> page.
            </p>
          )}
          <WasteSection lines={report.lines} total={report.waste_total} units={units} />
          <OverUseSection lines={report.lines} total={report.over_use_total} days={days} units={units} />
        </>
      )}
    </main>
  );
}

// ---- Waste: thrown away and lost ---------------------------------------------

function WasteSection({ lines, total, units }: { lines: WasteLine[]; total: string; units: UnitChoice }) {
  const rows = lines
    .filter((l) => Number(l.thrown_away) > 0 || Number(l.lost) > 0)
    .sort((a, b) => Number(b.waste_cost ?? -1) - Number(a.waste_cost ?? -1)); // biggest first, no cost last
  const bars = rows
    .filter((l) => l.waste_cost !== null && Number(l.waste_cost) > 0)
    .map((l) => ({ name: capitalise(l.ingredient), thrown: Number(l.thrown_cost) || null, lost: Number(l.lost_cost) || null }));

  return (
    <section aria-labelledby="waste" className="flex flex-col gap-3">
      <SectionHeader id="waste" title="Waste" total={formatBaht(total)}>
        Stock that was bought but never cooked: thrown away (mostly expired) or lost (spilled, a fridge failure). These are
        the discards and losses recorded on the Inventory page.
      </SectionHeader>
      <Card className="gap-0 py-0">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-muted-foreground">Nothing was thrown away or lost in this period.</p>
        ) : (
          <>
            {bars.length > 0 && (
              <div className="px-5 pt-5 pb-2">
                <WasteChart bars={bars} />
              </div>
            )}
            <Table head={["Ingredient", "Thrown away", "Lost", "Waste"]}>
              {rows.map((l) => (
                <tr key={l.ingredient_id} className="border-b last:border-b-0">
                  <td className="px-5 py-3 font-medium">{capitalise(l.ingredient)}</td>
                  <Num>{formatQuantity(l.thrown_away, l.unit, units)}</Num>
                  <Num>{formatQuantity(l.lost, l.unit, units)}</Num>
                  <Num>{l.waste_cost === null ? <Quiet>No cost set</Quiet> : formatBaht(l.waste_cost)}</Num>
                </tr>
              ))}
            </Table>
          </>
        )}
      </Card>
    </section>
  );
}

// ---- Over-use: actual vs expected ---------------------------------------------

function OverUseSection({ lines, total, days, units }: { lines: WasteLine[]; total: string; days: number; units: UnitChoice }) {
  const rows = lines
    .filter((l) => l.usage_days > 0)
    .sort((a, b) => Number(b.difference_cost ?? -Infinity) - Number(a.difference_cost ?? -Infinity)); // most baht first

  return (
    <section aria-labelledby="over-use" className="flex flex-col gap-3">
      <SectionHeader id="over-use" title="Over-use" total={`${formatSignedBaht(total)} net`}>
        What the kitchen really used, from the stock counts, against what the recipes say the sales needed. Plus means more
        than the recipes; minus means less. The total adds both, so small differences mostly cancel out. This is not waste:
        it can be bigger portions, but also a counting or recipe mistake.
      </SectionHeader>
      <Card className="gap-0 py-0">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-muted-foreground">
            No ingredient was counted on two days in a row in this period, so use cannot be compared.
          </p>
        ) : (
          <Table head={["Ingredient", "Expected", "Actual", "Difference", "%", "In baht", "Days counted"]}>
            {rows.map((l) => (
              <tr key={l.ingredient_id} className="border-b last:border-b-0">
                <td className="px-5 py-3 font-medium">{capitalise(l.ingredient)}</td>
                <Num>{formatQuantity(l.expected ?? "0", l.unit, units)}</Num>
                <Num>{formatQuantity(l.actual ?? "0", l.unit, units)}</Num>
                <Num>{withSign(formatQuantity(l.difference ?? "0", l.unit, units))}</Num>
                <Num>{l.difference_percent === null ? <Quiet>–</Quiet> : <Quiet>{withSign(`${l.difference_percent}%`)}</Quiet>}</Num>
                <Num>{l.difference_cost === null ? <Quiet>No cost set</Quiet> : formatSignedBaht(l.difference_cost)}</Num>
                <Num>
                  <Quiet>
                    {l.usage_days} of {days}
                  </Quiet>
                </Num>
              </tr>
            ))}
          </Table>
        )}
        <p className="border-t px-5 py-3 text-sm leading-relaxed text-muted-foreground">
          Expected = servings sold × the typed-in recipe. Only days with a stock count on that day and the day before are
          compared, so a day without a count is left out on both sides.
        </p>
      </Card>
    </section>
  );
}

// ---- small pieces ------------------------------------------------------------

function SectionHeader({ id, title, total, children }: { id: string; title: string; total: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id={id} className="text-xl font-semibold">{title}</h2>
        <p className="text-xl font-semibold tabular-nums">{total}</p>
      </div>
      <p className="max-w-3xl text-muted-foreground">{children}</p>
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] border-collapse text-left">
        <thead>
          <tr className="border-b text-sm text-muted-foreground">
            {head.map((h, i) => (
              <th key={i} scope="col" className={`px-5 py-2.5 font-medium ${i === 0 ? "" : "text-right"}`}>
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

function Num({ children }: { children: ReactNode }) {
  return <td className="px-5 py-3 text-right tabular-nums">{children}</td>;
}

function Quiet({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}
