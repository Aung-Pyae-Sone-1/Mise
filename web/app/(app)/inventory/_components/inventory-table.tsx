"use client";

import Link from "next/link";
import { useState } from "react";
import { ExpiryBadge } from "@/components/expiry-badge";
import { Input } from "@/components/ui/input";

export type Filter = "all" | "low" | "expiring";

// One row, already formatted by the server in the chosen unit.
export type Row = {
  id: number;
  name: string;
  stock: string;
  lasts: string | null; // "about 4 days"; null when there is no forecast at all
  runOut: boolean; // fewer than 3 days of stock left: red, wins over "Low"
  min: string;
  low: boolean;
  nextExpiry: { date: string; days: number } | null;
};

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "low", label: "Low stock" },
  { value: "expiring", label: "Expiring soon" },
];

// Search and filters run in the browser, on rows the server already sent.
export function InventoryTable({ rows, initialFilter }: { rows: Row[]; initialFilter: Filter }) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>(initialFilter);

  const q = query.trim().toLowerCase();
  const shown = rows
    .filter((r) => !q || r.name.toLowerCase().includes(q))
    .filter((r) => filter === "all" || (filter === "low" && r.low) || (filter === "expiring" && r.nextExpiry !== null && r.nextExpiry.days <= 7));

  return (
    <section className="flex flex-col gap-4" aria-label="Ingredients">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="search" className="sr-only">
          Search ingredients
        </label>
        <Input
          id="search"
          type="search"
          placeholder="Search ingredients"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="h-11 max-w-xs bg-card"
        />
        <div role="group" aria-label="Filter" className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              aria-pressed={filter === f.value}
              onClick={() => setFilter(f.value)}
              className={
                "min-h-11 rounded-full border px-4 text-sm " +
                (filter === f.value ? "border-foreground bg-foreground text-background" : "border-input bg-card hover:bg-muted")
              }
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[760px] border-collapse text-left">
          <thead>
            <tr className="border-b text-sm text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-medium">Ingredient</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">In stock</th>
              <th scope="col" className="px-5 py-3 font-medium">Lasts</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">Minimum</th>
              <th scope="col" className="px-5 py-3 font-medium">Status</th>
              <th scope="col" className="px-5 py-3 font-medium">Next expiry</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="border-b last:border-b-0 hover:bg-muted/50">
                <td className="px-5 py-3">
                  <Link href={`/inventory/${r.id}`} className="font-medium underline-offset-4 hover:underline">
                    {r.name}
                  </Link>
                </td>
                <td className="px-5 py-3 text-right tabular-nums">{r.stock}</td>
                <td className={"px-5 py-3 " + (r.runOut ? "font-semibold text-destructive" : "text-muted-foreground")}>{r.lasts ?? "-"}</td>
                <td className="px-5 py-3 text-right text-muted-foreground tabular-nums">{r.min}</td>
                <td className="px-5 py-3">
                  {/* Colour is never the only signal: each badge says what it means. */}
                  {r.runOut ? (
                    <span className="rounded-full bg-destructive/10 px-2.5 py-0.5 text-sm font-medium text-destructive">Will run out</span>
                  ) : r.low ? (
                    <span className="rounded-full bg-warning px-2.5 py-0.5 text-sm font-medium text-warning-foreground">Low</span>
                  ) : (
                    <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-sm font-medium text-primary">OK</span>
                  )}
                </td>
                <td className="px-5 py-3">
                  {r.nextExpiry ? <ExpiryBadge date={r.nextExpiry.date} daysLeft={r.nextExpiry.days} /> : <span className="text-muted-foreground">No expiry date</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && (
          <p className="px-5 py-8 text-center text-muted-foreground">
            {filter === "low" && !q ? "No ingredient is below its minimum." : filter === "expiring" && !q ? "Nothing expires in the next 7 days." : "No ingredient matches."}
          </p>
        )}
      </div>
    </section>
  );
}
