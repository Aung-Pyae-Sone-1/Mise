"use client";

import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from "recharts";

// Waste per ingredient in baht: one bar each, split into thrown away and lost.
// It runs in the browser only because Recharts draws the hover details there.
// The exact numbers are in the table under it (the chart is only for comparing),
// so bar lengths may use plain JavaScript numbers.
// null (not 0) for a part that is empty, so the hover box leaves it out.
export type WasteBar = { name: string; thrown: number | null; lost: number | null };

// Legend and hover box in the same order as the table: thrown away, then lost.
// (Recharts would sort them alphabetically.)
const order = (item: { dataKey?: unknown }) => (item.dataKey === "thrown" ? 0 : 1);

const baht = (n: number) => `฿${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;

export function WasteChart({ bars }: { bars: WasteBar[] }) {
  const height = 60 + bars.length * 40; // room for each bar, the axis and the legend
  return (
    <figure aria-label="Waste per ingredient, in baht" className="w-full">
      <BarChart
        layout="vertical"
        data={bars}
        margin={{ top: 4, right: 24, bottom: 4, left: 8 }}
        style={{ width: "100%", height }}
        responsive // follows the width of the card
      >
        <CartesianGrid horizontal={false} stroke="var(--border)" />
        <XAxis type="number" tickFormatter={baht} tick={{ fill: "var(--muted-foreground)", fontSize: "0.8125rem" }} stroke="var(--border)" />
        <YAxis type="category" dataKey="name" width={120} tick={{ fill: "var(--foreground)", fontSize: "0.875rem" }} stroke="var(--border)" />
        <Tooltip
          cursor={{ fill: "var(--muted)" }}
          formatter={(value) => baht(Number(value))}
          itemSorter={order}
          contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 8 }}
          labelStyle={{ color: "var(--popover-foreground)", fontWeight: 600 }}
          itemStyle={{ color: "var(--popover-foreground)" }} // text in text colour; the coloured mark shows which part
        />
        <Legend
          itemSorter={order}
          formatter={(value) => <span className="text-foreground">{value}</span>}
          wrapperStyle={{ fontSize: "0.875rem" }}
        />
        {/* A 2px line in the card colour keeps the two parts of a bar apart. Both
            parts round their outer end, because either one can be the whole bar. */}
        <Bar dataKey="thrown" name="Thrown away" stackId="waste" fill="var(--chart-1)" stroke="var(--card)" strokeWidth={2} barSize={20} radius={[0, 4, 4, 0]} />
        <Bar dataKey="lost" name="Lost" stackId="waste" fill="var(--chart-2)" stroke="var(--card)" strokeWidth={2} barSize={20} radius={[0, 4, 4, 0]} />
      </BarChart>
    </figure>
  );
}
