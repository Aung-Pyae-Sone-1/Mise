"use client";

import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from "recharts";
import { formatBusinessDay, formatShortDate } from "@/lib/format";

// Sales per day for the owner's dashboard: one series, so no legend (the
// heading names it). It runs in the browser only for the hover details.
// Bar lengths may use JavaScript numbers; the exact baht are in the table and
// the tiles, which are worked out in the database.
export type SalesBar = { day: string; sales: number };

const baht = (n: number) => `฿${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const thousands = (n: number) => (n === 0 ? "฿0" : `฿${(n / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 })}k`);

export function SalesChart({ bars }: { bars: SalesBar[] }) {
  return (
    <figure aria-label="Sales per day, in baht" className="w-full">
      <BarChart data={bars} margin={{ top: 8, right: 8, bottom: 0, left: 0 }} style={{ width: "100%", height: 260 }} responsive>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis
          dataKey="day"
          tickFormatter={formatShortDate}
          interval={6} // one label a week
          tick={{ fill: "var(--muted-foreground)", fontSize: "0.8125rem" }}
          stroke="var(--border)"
        />
        <YAxis tickFormatter={thousands} width={56} tick={{ fill: "var(--muted-foreground)", fontSize: "0.8125rem" }} stroke="var(--border)" />
        <Tooltip
          cursor={{ fill: "var(--muted)" }}
          labelFormatter={(day) => formatBusinessDay(String(day))}
          formatter={(value) => [baht(Number(value)), "Sales"]}
          contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8 }}
          labelStyle={{ color: "var(--popover-foreground)", fontWeight: 600 }}
          itemStyle={{ color: "var(--popover-foreground)" }}
        />
        <Bar dataKey="sales" fill="var(--chart-3)" radius={[4, 4, 0, 0]} maxBarSize={24} />
      </BarChart>
    </figure>
  );
}
