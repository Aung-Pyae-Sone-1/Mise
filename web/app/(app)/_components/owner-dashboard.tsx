import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { formatBaht, formatShortDate, formatSignedBaht, withSign } from "@/lib/format";
import { reportPeriod } from "@/lib/queries/periods";
import { dailySales, salesSummary, weeklyDishSales, type SalesWeek } from "@/lib/queries/sales";
import { getWasteReport } from "@/lib/queries/waste";
import { SalesChart } from "./sales-chart";
import { SummaryCard } from "./summary-card";

// The owner's part of the home page (feature 7, plan section 2): sales of the
// last 7 days, waste and over-use, sales per day, and sales revenue per dish
// per week. Only rendered for users who may see money (the home page checks
// viewReports), so staff never receive these numbers.
// Every period ends on the last day with uploaded sales, like the reports.
// It starts with the Sales summary card (Phase 6).
type SummaryParams = { kindParam: string | string[] | undefined; startParam: string | string[] | undefined };

export async function OwnerDashboard({ businessId, summary: summaryParams }: { businessId: number; summary: SummaryParams }) {
  const [summary, week, month, weekly] = await Promise.all([
    salesSummary(businessId),
    reportPeriod(businessId, 7),
    reportPeriod(businessId, 28),
    weeklyDishSales(businessId),
  ]);
  if (!summary || !week || !month || !weekly) {
    return (
      <Section>
        <p className="text-muted-foreground">No sales uploaded yet. The numbers appear after the first sales upload.</p>
      </Section>
    );
  }
  const [waste, days] = await Promise.all([getWasteReport(businessId, week), dailySales(businessId, month)]);

  return (
    <Section upTo={summary.to}>
      <SummaryCard businessId={businessId} {...summaryParams} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Tile label="Sales, last 7 days" value={formatBaht(summary.sales)}>
          {summary.change_percent === null
            ? "No sales in the 7 days before"
            : `${withSign(`${summary.change_percent}%`)} vs the 7 days before (${formatBaht(summary.previous_sales)})`}
        </Tile>
        <Tile label="Waste, last 7 days" value={formatBaht(waste.waste_total)} href="/reports">
          Thrown away and lost
        </Tile>
        <Tile label="Over-use, last 7 days" value={`${formatSignedBaht(waste.over_use_total)} net`} href="/reports">
          Actual use vs the recipes
        </Tile>
      </div>

      <Card className="gap-3 px-5 py-5">
        <h3 className="font-semibold">
          Sales per day, last 28 days{" "}
          <span className="font-normal text-muted-foreground">
            ({formatShortDate(month.from)} to {formatShortDate(month.to)})
          </span>
        </h3>
        <SalesChart bars={days.map((d) => ({ day: d.day, sales: Number(d.sales) }))} />
      </Card>

      <Card className="gap-0 py-0">
        <h3 className="px-5 pt-5 pb-3 font-semibold">Sales per dish per week</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left">
            <thead>
              <tr className="border-y text-sm text-muted-foreground">
                <th scope="col" className="px-5 py-2.5 font-medium">Dish</th>
                {weekly.weeks.map((w) => (
                  <th key={w.start} scope="col" className="px-4 py-2.5 text-right font-medium">
                    <WeekHeading week={w} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weekly.dishes.map((d) => (
                <tr key={d.menu_item_id} className="border-b">
                  <th scope="row" className="px-5 py-3 font-medium">
                    {d.name}
                    {!d.active && <span className="font-normal text-muted-foreground"> (off the menu)</span>}
                  </th>
                  {d.sales.map((s, i) => (
                    <td key={weekly.weeks[i].start} className="px-4 py-3 text-right tabular-nums">
                      {formatBaht(s)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {/* The total row in <tfoot>, tinted with the theme's own colour so it stands
                out in every theme. Text stays above 11:1 on the tint (checked for each theme). */}
            <tfoot>
              <tr className="border-t-2 border-primary/40 bg-primary/12 font-semibold">
                <th scope="row" className="px-5 py-3">Total</th>
                {weekly.totals.map((t, i) => (
                  <td key={weekly.weeks[i].start} className="px-4 py-3 text-right tabular-nums">
                    {formatBaht(t)}
                  </td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="border-t px-5 py-3 text-sm text-muted-foreground">
          Weeks run Monday to Sunday. Sales = servings × the price on the day they were sold. Sorted by the last full week.
        </p>
      </Card>
    </Section>
  );
}

function Section({ upTo, children }: { upTo?: string; children: ReactNode }) {
  return (
    <section aria-labelledby="sales" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="sales" className="text-xl font-semibold">Sales and waste</h2>
        {upTo && (
          <p className="text-muted-foreground">Up to {formatShortDate(upTo)}, the last day with uploaded sales. Only you see this part.</p>
        )}
      </div>
      {children}
    </section>
  );
}

// "23 Nov to 28 Nov" and, for the week that is not over yet, "so far, 6 days".
function WeekHeading({ week }: { week: SalesWeek }) {
  return (
    <span className="flex flex-col items-end">
      <span>
        {formatShortDate(week.start)} to {formatShortDate(week.end)}
      </span>
      {week.days < 7 && <span className="text-xs">so far, {week.days} {week.days === 1 ? "day" : "days"}</span>}
    </span>
  );
}

function Tile({ label, value, href, children }: { label: string; value: string; href?: string; children: ReactNode }) {
  const body = (
    <>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-2xl font-semibold tabular-nums">{value}</span>
      <span className="text-sm text-muted-foreground">{children}</span>
    </>
  );
  const box = "flex flex-col gap-1 rounded-xl border bg-card p-5";
  return href ? (
    <Link href={href} className={`${box} hover:shadow-sm`}>
      {body}
      <span className="pt-1 text-sm font-medium text-primary">Open the waste report</span>
    </Link>
  ) : (
    <div className={box}>{body}</div>
  );
}
