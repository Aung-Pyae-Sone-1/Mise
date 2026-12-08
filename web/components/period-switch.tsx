import Link from "next/link";
import { formatShortDate } from "@/lib/format";
import { PERIOD_DAYS, type PeriodDays } from "@/lib/period";
import type { Period } from "@/lib/queries/periods";

// "Last 7 days | Last 28 days", as plain links (?days=28), so the server makes
// the page for the chosen period and no JavaScript is needed. The open choice is
// marked for screen readers too (aria-current).
export function PeriodSwitch({ href, current }: { href: string; current: PeriodDays }) {
  return (
    <nav aria-label="Period" className="inline-flex rounded-lg border p-1">
      {PERIOD_DAYS.map((days) => (
        <Link
          key={days}
          href={`${href}?days=${days}`}
          aria-current={days === current ? "page" : undefined}
          scroll={false}
          className={
            "inline-flex min-h-9 items-center rounded-md px-3 text-sm " +
            (days === current ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:text-foreground")
          }
        >
          Last {days} days
        </Link>
      ))}
    </nav>
  );
}

// "22 Nov to 28 Nov": which days the numbers cover.
export function periodText(period: Period): string {
  return `${formatShortDate(period.from)} to ${formatShortDate(period.to)}`;
}
