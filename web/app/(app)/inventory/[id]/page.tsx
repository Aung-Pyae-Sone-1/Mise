import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ExpiryBadge } from "@/components/expiry-badge";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { forecastNote, FORECAST_DAYS, stockForecast } from "@/lib/forecast";
import { capitalise, formatClockTime, formatDaysLeft, formatShortDate } from "@/lib/format";
import { willRunOut } from "@/lib/levels";
import { listBatches } from "@/lib/queries/batches";
import { currentBusinessDay } from "@/lib/queries/business";
import { listIngredients } from "@/lib/queries/ingredients";
import { listAdjustments, listCounts } from "@/lib/queries/stock";
import { getUnitChoice } from "@/lib/unit-choice";
import { formatQuantity, toChosenAmount } from "@/lib/units";
import { DeleteBatchButton } from "./_components/delete-batch-button";
import { DeliveryForm } from "./_components/delivery-form";
import { DetailsForm } from "./_components/details-form";
import { DiscardForm } from "./_components/discard-form";

export const metadata: Metadata = { title: "Ingredient" };
export const instant = false;

type Count = { id: number; counted_qty: string; counted_at: Date; business_day: string; counted_by: string | null };
type Adjustment = { id: number; qty_change: string; reason: "discard" | "loss" | "correction"; adjusted_on: string; note: string | null; created_by: string | null };
type HistoryEntry = { key: string; day: string; rank: number; at: number; time: string; text: string; note?: string | null; by: string | null };

const REASON = { discard: "Thrown away", loss: "Lost", correction: "Count correction" } as const;

// /inventory/[id]: one ingredient. Its batches, its history, and the three jobs
// that belong here (plan: every stock job lives in exactly one place):
// add a delivery, record a discard or loss, edit the details.
export default async function IngredientPage({ params }: PageProps<"/inventory/[id]">) {
  const user = await requirePageUser("viewDashboard");
  const { id: raw } = await params;
  if (!/^[1-9]\d{0,14}$/.test(raw)) notFound(); // not a plain id: no such page
  const id = Number(raw);

  const today = await currentBusinessDay(user.businessId);
  const units = await getUnitChoice();
  // Every query filters by the user's business: another business's id finds nothing.
  const [ingredients, batches, counts, adjustments] = await Promise.all([
    listIngredients(user.businessId, today),
    listBatches(user.businessId, id),
    listCounts(user.businessId, id) as Promise<Count[] | null>,
    listAdjustments(user.businessId, id) as Promise<Adjustment[] | null>,
  ]);
  const ingredient = ingredients.find((i) => i.id === id);
  if (!ingredient || !batches || !counts || !adjustments) notFound();

  const unit = ingredient.unit;
  const show = (qty: string) => formatQuantity(qty, unit, units);
  // How long the stock lasts (never throws: without the ML service the page still loads).
  const forecast = ingredient.active ? await stockForecast(user.businessId, [ingredient]) : null;
  const ahead = forecast?.status === "ok" ? forecast.ingredients.get(id) : undefined;
  const inStock = batches.filter((b) => Number(b.qty_remaining) > 0 && (b.expires_at === null || b.expires_at >= today));
  const expiredOnShelf = batches.filter((b) => Number(b.qty_remaining) > 0 && b.expires_at !== null && b.expires_at < today);
  const olderCount = batches.length - inStock.length - expiredOnShelf.length;

  // One timeline from three tables. Within a day: counts (evening) first,
  // then discards and corrections, then deliveries (morning).
  const history: HistoryEntry[] = [
    ...counts.map((c) => ({
      key: `c${c.id}`, day: c.business_day, rank: 2, at: new Date(c.counted_at).getTime(), time: formatClockTime(new Date(c.counted_at)),
      text: `Counted ${show(c.counted_qty)}`, by: c.counted_by,
    })),
    ...adjustments.map((a) => ({
      key: `a${a.id}`, day: a.adjusted_on, rank: 1, at: a.id, time: "",
      text: `${REASON[a.reason]} ${a.qty_change.startsWith("-") ? "−" : "+"}${show(a.qty_change.replace(/^-/, ""))}`,
      note: a.note, by: a.created_by,
    })),
    ...batches.filter((b) => b.source === "delivery").map((b) => ({
      key: `b${b.id}`, day: b.received_at, rank: 0, at: b.id, time: "", text: `Delivery ${show(b.qty_received)}`, by: null,
    })),
  ]
    // Sort by the real moment, not the clock text: a count at 00:30 inside a late
    // closing window belongs to the day before and comes after that day's 22:00.
    .sort((x, y) => y.day.localeCompare(x.day) || y.rank - x.rank || y.at - x.at)
    .slice(0, 30);

  const initial = {
    name: ingredient.name,
    cost: ingredient.cost_per_unit === null ? "" : String(Number(ingredient.cost_per_unit)),
    min: ingredient.min_level === null ? "" : toChosenAmount(ingredient.min_level, unit, units),
    max: ingredient.max_level === null ? "" : toChosenAmount(ingredient.max_level, unit, units),
  };

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <Link href="/inventory" className="w-fit py-2 text-sm text-primary hover:underline">
        Back to inventory
      </Link>

      <header className="flex flex-wrap items-end justify-between gap-6">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">{capitalise(ingredient.name)}</h1>
            {!ingredient.active && <Badge variant="secondary">Switched off</Badge>}
          </div>
          <p className="text-muted-foreground">Stored in {unit}. Stock leaves out expired batches.</p>
          {forecast && (
            <p className="text-sm text-muted-foreground">
              {ahead && ahead.days_left !== null && `Forecast use in the next 7 days: ${show(ahead.week_use)}. `}
              {forecastNote(forecast, formatShortDate)}
            </p>
          )}
        </div>
        <dl className="flex flex-wrap gap-3">
          <Stat label="In stock" value={show(ingredient.stock)} />
          {ahead && <Stat label="Lasts" value={formatDaysLeft(ahead.days_left, FORECAST_DAYS, ingredient.stock)} danger={willRunOut(ahead.days_left)} />}
          <Stat label="Minimum" value={ingredient.min_level === null ? "Not set" : show(ingredient.min_level)} />
          <Stat label="Maximum" value={ingredient.max_level === null ? "Not set" : show(ingredient.max_level)} />
          <Stat label={`Cost per ${unit}`} value={ingredient.cost_per_unit === null ? "Not set" : `฿${Number(ingredient.cost_per_unit)}`} />
        </dl>
      </header>

      <div className="flex flex-wrap items-start gap-6">
        <div className="flex min-w-0 flex-[999_1_36rem] flex-col gap-6">
          <Card className="gap-0 py-0">
            <h2 className="px-5 pt-5 pb-3 text-lg font-semibold">Batches in stock</h2>
            {expiredOnShelf.map((b) => (
              <p key={b.id} className="mx-5 mb-3 rounded-lg bg-destructive/5 px-4 py-2.5 text-sm text-destructive">
                {show(b.qty_remaining)} expired on {formatShortDate(b.expires_at ?? "")}. It no longer counts as stock and is written
                off at the next count or discard.
              </p>
            ))}
            {inStock.length === 0 ? (
              <p className="px-5 pb-5 text-muted-foreground">No stock on record.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[560px] border-collapse text-left">
                  <thead>
                    <tr className="border-y text-sm text-muted-foreground">
                      <th scope="col" className="px-5 py-2.5 font-medium">Received</th>
                      <th scope="col" className="px-5 py-2.5 text-right font-medium">Received qty</th>
                      <th scope="col" className="px-5 py-2.5 text-right font-medium">Left</th>
                      <th scope="col" className="px-5 py-2.5 font-medium">Expires</th>
                      <th scope="col" className="px-5 py-2.5"><span className="sr-only">Actions</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {inStock.map((b) => (
                      <tr key={b.id} className="border-b last:border-b-0">
                        <td className="px-5 py-3">
                          {formatShortDate(b.received_at)}
                          {b.source === "correction" && <span className="ml-2 text-sm text-muted-foreground">(from a count)</span>}
                        </td>
                        <td className="px-5 py-3 text-right tabular-nums">{show(b.qty_received)}</td>
                        <td className="px-5 py-3 text-right tabular-nums">{show(b.qty_remaining)}</td>
                        <td className="px-5 py-3">
                          {b.expires_at === null ? (
                            <span className="text-muted-foreground">No expiry date</span>
                          ) : (
                            <ExpiryBadge date={b.expires_at} daysLeft={daysBetween(today, b.expires_at)} />
                          )}
                        </td>
                        <td className="px-5 py-2 text-right">
                          {/* Only today's untouched deliveries can be undone; the server checks again. */}
                          {b.source === "delivery" && b.received_at === today && b.qty_remaining === b.qty_received && (
                            <DeleteBatchButton batchId={b.id} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {olderCount > 0 && (
              <p className="border-t px-5 py-3 text-sm text-muted-foreground">
                {olderCount} older {olderCount === 1 ? "batch is" : "batches are"} used up.
              </p>
            )}
          </Card>

          <Card className="gap-3 px-5 py-5">
            <h2 className="text-lg font-semibold">History</h2>
            {history.length === 0 ? (
              <p className="text-muted-foreground">Nothing recorded yet.</p>
            ) : (
              <ul className="flex flex-col">
                {history.map((h) => (
                  <li key={h.key} className="flex flex-wrap justify-between gap-x-6 gap-y-1 border-b py-2.5 last:border-b-0">
                    <span>
                      {h.text}
                      {h.note && <span className="text-muted-foreground"> ({h.note})</span>}
                    </span>
                    <span className="text-sm text-muted-foreground">
                      {formatShortDate(h.day)}
                      {h.time && `, ${h.time}`}
                      {h.by && `, ${h.by}`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <aside className="flex flex-[1_1_20rem] flex-col gap-6" aria-label="Stock jobs">
          <DeliveryForm ingredientId={id} unit={unit} units={units} today={today} currentCost={initial.cost} />
          <DiscardForm ingredientId={id} unit={unit} units={units} stockNow={show(ingredient.stock)} />
          <DetailsForm ingredientId={id} unit={unit} units={units} initial={initial} />
        </aside>
      </div>
    </main>
  );
}

// danger: shown in red, with "Will run out" written out (colour is never the only signal).
function Stat({ label, value, danger = false }: { label: string; value: string; danger?: boolean }) {
  return (
    <div className={"min-w-32 rounded-lg border px-4 py-2.5 " + (danger ? "border-destructive/30 bg-destructive/5" : "bg-card")}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className={"text-lg font-semibold tabular-nums " + (danger ? "text-destructive" : "")}>{value}</dd>
      {danger && <dd className="text-sm font-medium text-destructive">Will run out</dd>}
    </div>
  );
}

// Whole days from one "YYYY-MM-DD" to another. Both are read as midnight UTC,
// so the difference is an exact number of days, whatever the time zone.
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
