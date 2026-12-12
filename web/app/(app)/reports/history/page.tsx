import type { Metadata } from "next";
import Link from "next/link";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { describeChange, whoText } from "@/lib/change-text";
import { formatDayAndTime } from "@/lib/format";
import { listChanges } from "@/lib/queries/audit";
import { getUnitChoice } from "@/lib/unit-choice";
import { ReportTabs } from "../_components/report-tabs";

export const metadata: Metadata = { title: "Change history" };
export const instant = false;

// /reports/history: who changed what (feature 11), owner only. The rows come
// from audit_log, written in the same transaction as each change: ingredient
// details (also by staff), dish names and prices, replaced or deleted uploads.
// Newest first, 50 at a time; "Older changes" passes the last row's id.
export default async function ChangeHistoryPage({ searchParams }: PageProps<"/reports/history">) {
  const user = await requirePageUser("viewReports"); // staff are sent to the home page
  const raw = (await searchParams).before;
  // A plain positive whole number, or the newest page. Anything else is ignored.
  const before = typeof raw === "string" && /^[1-9]\d{0,14}$/.test(raw) ? Number(raw) : null;
  const [{ rows, more }, units] = await Promise.all([listChanges(user.businessId, before), getUnitChoice()]);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-col gap-3">
        <ReportTabs current="/reports/history" />
        <h1 className="text-3xl font-semibold tracking-tight">Change history</h1>
        <p className="max-w-prose text-muted-foreground">
          Who changed what: ingredient details (staff can change these too), dish names and prices, and sales uploads
          that were replaced or deleted. Stock counts, deliveries and discards keep their own history on each ingredient&apos;s page.
        </p>
      </header>

      <Card className="gap-0 py-0">
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-muted-foreground">
            {before === null ? "No changes recorded yet." : "No older changes."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left">
              <thead>
                <tr className="border-b text-sm text-muted-foreground">
                  <th scope="col" className="px-5 py-2.5 font-medium">When</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Who</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">What</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Change</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => {
                  const c = describeChange(row, units);
                  return (
                    <tr key={row.id} className="border-b align-top last:border-b-0">
                      <td className="px-5 py-3 whitespace-nowrap tabular-nums">{formatDayAndTime(row.at)}</td>
                      <td className="px-4 py-3">{whoText(row)}</td>
                      <td className="px-4 py-3">{c.what}</td>
                      <td className="px-4 py-3">
                        <span className="font-medium">{c.field}:</span>{" "}
                        {c.after === null ? (
                          <span>{c.before}</span>
                        ) : (
                          <>
                            <span className="text-muted-foreground">{c.before ?? "not set"}</span>
                            <span aria-label="changed to"> → </span>
                            <span>{c.after}</span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <nav aria-label="Pages" className="flex gap-4">
        {before !== null && (
          <Link href="/reports/history" className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
            Newest changes
          </Link>
        )}
        {more && (
          <Link
            href={`/reports/history?before=${rows.at(-1)!.id}`}
            className="inline-flex min-h-11 items-center font-medium text-primary hover:underline"
          >
            Older changes
          </Link>
        )}
      </nav>
    </main>
  );
}
