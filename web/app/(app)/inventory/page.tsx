import type { Metadata } from "next";
import Link from "next/link";
import { ExpiryBadge } from "@/components/expiry-badge";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { forecastNote, FORECAST_DAYS, stockForecast } from "@/lib/forecast";
import { capitalise, formatDaysLeft, formatShortDate } from "@/lib/format";
import { expiryLevel, isBelowMinimum, willRunOut } from "@/lib/levels";
import { listExpiringBatches } from "@/lib/queries/batches";
import { currentBusinessDay } from "@/lib/queries/business";
import { listIngredients } from "@/lib/queries/ingredients";
import { getUnitChoice } from "@/lib/unit-choice";
import { formatQuantity } from "@/lib/units";
import { AddIngredientForm } from "./_components/add-ingredient-form";
import { InventoryTable, type Filter, type Row } from "./_components/inventory-table";

export const metadata: Metadata = { title: "Inventory" };
export const instant = false;

// /inventory: every ingredient with its stock, and the 7-day expiry list.
// The server reads and formats everything; the browser only searches and filters
// the rows it was given (no extra requests while typing).
export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const user = await requirePageUser("viewDashboard");
  const today = await currentBusinessDay(user.businessId);
  const units = await getUnitChoice();
  const [ingredients, expiring] = await Promise.all([
    listIngredients(user.businessId, today),
    listExpiringBatches(user.businessId, today),
  ]);

  // Switched-off ingredients are hidden; their history stays in the database.
  const active = ingredients.filter((i) => i.active);
  // How long the stock lasts. Never throws: without the ML service the page still loads.
  const forecast = await stockForecast(user.businessId, active);
  const rows: Row[] = active.map((i) => {
    const f = forecast.status === "ok" ? forecast.ingredients.get(i.id) : undefined;
    return {
      id: i.id,
      name: capitalise(i.name),
      stock: formatQuantity(i.stock, i.unit, units),
      lasts: f ? formatDaysLeft(f.days_left, FORECAST_DAYS, i.stock) : null,
      runOut: f ? willRunOut(f.days_left) : false,
      min: i.min_level === null ? "Not set" : formatQuantity(i.min_level, i.unit, units),
      low: isBelowMinimum(i.stock, i.min_level),
      nextExpiry: i.next_expiry === null || i.next_expiry_days === null ? null : { date: i.next_expiry, days: i.next_expiry_days },
    };
  });

  // The home page links here with ?filter=low or ?filter=expiring.
  const { filter } = await searchParams;
  const initialFilter: Filter = filter === "low" || filter === "expiring" ? filter : "all";

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">Inventory</h1>
          <p className="text-muted-foreground">
            {rows.length} ingredients. Stock leaves out expired batches.
          </p>
          <p className="text-sm text-muted-foreground">{forecastNote(forecast, formatShortDate)}</p>
        </div>
        <AddIngredientForm units={units} />
      </header>

      <Card className="gap-4 px-6 py-5" aria-labelledby="expiring">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="expiring" className="text-lg font-semibold">
            Expiring in the next 7 days
          </h2>
          <span className="text-sm text-muted-foreground">Use these first</span>
        </div>
        {expiring.length === 0 ? (
          <p className="text-muted-foreground">Nothing expires in the next 7 days.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {expiring.map((b) => {
              const level = expiryLevel(b.days_left);
              const frame =
                level === "urgent" ? "border-destructive/30 bg-destructive/5" : level === "soon" ? "border-warning-border bg-warning-soft" : "bg-card";
              return (
                <li key={b.batch_id}>
                  <Link href={`/inventory/${b.ingredient_id}`} className={`flex h-full flex-col gap-1.5 rounded-lg border p-4 hover:shadow-sm ${frame}`}>
                    <span className="font-semibold">{capitalise(b.name)}</span>
                    <span>{formatQuantity(b.qty_remaining, b.unit, units)}</span>
                    <span>
                      <ExpiryBadge date={b.expires_at} daysLeft={b.days_left} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <InventoryTable rows={rows} initialFilter={initialFilter} />
    </main>
  );
}
