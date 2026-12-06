import Link from "next/link";
import type { ReactNode } from "react";
import { formatBusinessDay, formatClockTime } from "@/lib/format";
import type { ClosingStatus } from "@/lib/queries/business";

// Top of every closing page: the day, the closing window, the two jobs (the same
// checklist as the card on the home page) and the tabs. Each page reads the
// status itself, so after saving, router.refresh() updates the ticks here too.

const TABS = [
  { href: "/closing", label: "1. Upload sales" },
  { href: "/closing/count", label: "2. Count stock" },
  { href: "/closing/uploads", label: "Past uploads" },
] as const;

export type ClosingTab = (typeof TABS)[number]["href"];

export function ClosingHeader({ status, current }: { status: ClosingStatus; current: ClosingTab }) {
  const counted = status.ingredients_counted >= status.ingredients_total;
  const from = formatClockTime(status.window_starts_at);
  const until = formatClockTime(status.window_ends_at);
  const window =
    status.state === "before"
      ? `The closing window is ${from} to ${until}.`
      : status.state === "open"
        ? `The closing window is open until ${until}.`
        : `The closing window ended at ${until}. You can still finish: it is a reminder, not a lock.`;

  return (
    <header className="flex flex-col gap-5">
      <div className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Daily closing</h1>
        <p className="text-muted-foreground">
          Business day: {formatBusinessDay(status.business_day)}. {window}
        </p>
      </div>

      <ol className="flex flex-wrap gap-3" aria-label="Closing jobs">
        <Job label="1. Sales upload" done={status.sales_uploaded}>
          {status.sales_uploaded ? "Uploaded" : "Not uploaded yet"}
        </Job>
        <Job label="2. Stock count" done={counted}>
          {status.ingredients_counted} of {status.ingredients_total} counted
        </Job>
      </ol>
      {status.done && <p className="font-medium text-primary">Sales uploaded and all stock counted. Done for today.</p>}

      <nav aria-label="Closing pages" className="flex flex-wrap gap-1 border-b">
        {TABS.map((tab) => {
          const active = tab.href === current;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              aria-current={active ? "page" : undefined}
              className={
                "-mb-px inline-flex min-h-11 items-center border-b-2 px-4 " +
                (active ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")
              }
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </header>
  );
}

// "Done" is written in words as well as shown in colour.
function Job({ label, done, children }: { label: string; done: boolean; children: ReactNode }) {
  return (
    <li className="min-w-44 rounded-lg border bg-card px-4 py-2.5">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={done ? "font-semibold text-primary" : "font-semibold text-warning-foreground"}>
        {done && <span aria-hidden>✓ </span>}
        {children}
      </div>
    </li>
  );
}
