"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { sendJson } from "@/lib/api-client";
import { formatQuantity, toStoredAmount, unitLabel, type Unit, type UnitChoice } from "@/lib/units";

type Row = { id: number; name: string; unit: Unit; today: string | null };
type Saved = { counted_qty: string; recorded_before: string; correction: string };
type Outcome = { tone: "ok" | "problem"; text: string; link?: boolean };

// The count list. Each filled box is saved with its own request, one after the
// other: each count is its own transaction on the server, so one refused count
// never undoes the others. Boxes left empty are simply not counted yet.
export function CountList({ rows, units }: { rows: Row[]; units: UnitChoice }) {
  const router = useRouter();
  const [values, setValues] = useState<Record<number, string>>({});
  const [outcomes, setOutcomes] = useState<Record<number, Outcome>>({});
  const [pending, setPending] = useState(false);
  const [summary, setSummary] = useState("");

  const filled = rows.filter((r) => (values[r.id] ?? "").trim() !== "");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (filled.length === 0) return setSummary("Fill in at least one count first.");
    setPending(true);
    setSummary("");
    const next: Record<number, Outcome> = {};
    const left = { ...values };
    let saved = 0;

    for (const row of filled) {
      const amount = toStoredAmount(values[row.id], row.unit, units);
      if (!amount.ok) {
        next[row.id] = { tone: "problem", text: `Not saved: the count ${amount.error}.` };
        continue;
      }
      const result = await sendJson<{ count: Saved }>("POST", `/api/ingredients/${row.id}/counts`, { counted_qty: amount.value });
      if (result.ok) {
        next[row.id] = { tone: "ok", text: describe(result.data.count, row.unit, units) };
        delete left[row.id]; // saved: empty the box, the "Today" column shows it now
        saved++;
      } else if (result.status === 409) {
        next[row.id] = {
          tone: "problem",
          text: `Not saved: more than the records allow (at most 5% or ${row.unit === "pcs" ? "2 pcs" : `50 ${row.unit}`} above them, whichever is more). Was a delivery not entered?`,
          link: true,
        };
      } else if (result.status === 404) {
        next[row.id] = { tone: "problem", text: "Not saved: this ingredient was switched off. Reload the page." };
      } else {
        next[row.id] = { tone: "problem", text: `Not saved: ${result.fields.counted_qty ? `the count ${result.fields.counted_qty}` : result.error}.` };
      }
    }

    setOutcomes(next);
    setValues(left);
    setPending(false);
    const problems = filled.length - saved;
    setSummary(
      `${saved} ${saved === 1 ? "count" : "counts"} saved` + (problems > 0 ? `, ${problems} not saved. See the red notes in the list.` : "."),
    );
    if (saved > 0) router.refresh(); // "Today" column and the checklist above
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <Card className="gap-0 overflow-x-auto py-0">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b text-sm text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-medium">Ingredient</th>
              <th scope="col" className="px-5 py-3 font-medium">Counted today</th>
              <th scope="col" className="w-56 px-5 py-3 font-medium">Count now</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const outcome = outcomes[row.id];
              const label = unitLabel(row.unit, units);
              return (
                <tr key={row.id} className="border-b align-top last:border-b-0">
                  <td className="px-5 py-3">
                    <div className="font-medium">{row.name}</div>
                    {outcome && (
                      <p className={"mt-1 text-sm " + (outcome.tone === "ok" ? "text-primary" : "text-destructive")} role={outcome.tone === "problem" ? "alert" : undefined}>
                        {outcome.text}{" "}
                        {outcome.link && (
                          <Link href={`/inventory/${row.id}`} className="font-medium underline">
                            Add the delivery
                          </Link>
                        )}
                      </p>
                    )}
                  </td>
                  <td className="px-5 py-3 text-muted-foreground">{row.today ?? <span className="text-warning-foreground">Not counted yet</span>}</td>
                  <td className="px-5 py-2">
                    <div className="flex items-center gap-2">
                      <Input
                        id={`count-${row.id}`}
                        inputMode="decimal"
                        aria-label={`Count of ${row.name} in ${label}`}
                        value={values[row.id] ?? ""}
                        onChange={(e) => setValues((v) => ({ ...v, [row.id]: e.target.value }))}
                        className="h-11"
                      />
                      <span className="w-8 text-sm text-muted-foreground">{label}</span>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </Card>

      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit" disabled={pending} className="h-11">
          {pending ? "Saving…" : filled.length > 0 ? `Save ${filled.length} ${filled.length === 1 ? "count" : "counts"}` : "Save counts"}
        </Button>
        {summary && (
          <p role="status" className="text-sm">
            {summary}
          </p>
        )}
      </div>
    </form>
  );
}

// What the server answered, in words: did the count match the records?
function describe(count: Saved, unit: Unit, units: UnitChoice): string {
  const show = (qty: string) => formatQuantity(qty, unit, units);
  if (count.correction === "0" || /^-?0(\.0+)?$/.test(count.correction)) return "Saved. It matches the records.";
  const more = !count.correction.startsWith("-");
  const size = count.correction.replace(/^-/, "");
  return `Saved. ${show(size)} ${more ? "more" : "less"} than the records (${show(count.recorded_before)}), so the stock was corrected.`;
}
