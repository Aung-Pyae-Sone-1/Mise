import Link from "next/link";

// "Waste | Change history": the two report pages, as plain links.
// The open page is marked for screen readers too (aria-current).
const TABS = [
  { href: "/reports", label: "Waste" },
  { href: "/reports/history", label: "Change history" },
] as const;

export function ReportTabs({ current }: { current: (typeof TABS)[number]["href"] }) {
  return (
    <nav aria-label="Reports" className="inline-flex self-start rounded-lg border p-1">
      {TABS.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.href === current ? "page" : undefined}
          className={
            "inline-flex min-h-9 items-center rounded-md px-3 text-sm " +
            (tab.href === current ? "bg-primary font-semibold text-primary-foreground" : "text-muted-foreground hover:text-foreground")
          }
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}
