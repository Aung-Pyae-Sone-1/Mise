import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/auth/permissions";
import { forecastNote, FORECAST_DAYS, stockForecast } from "@/lib/forecast";
import { capitalise, formatBusinessDay, formatClockTime, formatDaysLeft, formatExpiresIn, formatShortDate } from "@/lib/format";
import { expiryLevel, isBelowMinimum, RUN_OUT_DAYS, willRunOut } from "@/lib/levels";
import { listExpiringBatches } from "@/lib/queries/batches";
import { currentBusinessDay, getClosingStatus } from "@/lib/queries/business";
import { listIngredients } from "@/lib/queries/ingredients";
import { listOverRecipe, OVER_RECIPE_LIMIT_PERCENT } from "@/lib/queries/menu";
import { getUnitChoice } from "@/lib/unit-choice";
import { formatQuantity } from "@/lib/units";
import { OwnerDashboard } from "./_components/owner-dashboard";

// Home page "/": what needs doing today. Everyone lands here after login.
// It reads with the same query functions the API routes use, on the server, so
// no data is fetched by the browser and the role check above covers it all.
// Under it, the owner's dashboard (sales, waste, sales per dish per week).
export const instant = false;

export default async function HomePage({ searchParams }: PageProps<"/">) {
  const user = await requirePageUser("viewDashboard");
  const isOwner = user.role === "owner";
  const today = await currentBusinessDay(user.businessId);
  const units = await getUnitChoice(); // g or kg, chosen with the switch in the top bar

  // Independent questions, asked at the same time rather than one after another.
  const [closing, expiring, ingredients, overRecipe] = await Promise.all([
    getClosingStatus(user.businessId),
    listExpiringBatches(user.businessId, today),
    listIngredients(user.businessId, today),
    // Only the owner can change recipes, so only the owner is shown this alert.
    isOwner ? listOverRecipe(user.businessId) : Promise.resolve([]),
  ]);

  // Will run out: fewer than 3 days of stock left (owner and staff: no money in it).
  const active = ingredients.filter((i) => i.active);
  const forecast = await stockForecast(user.businessId, active);
  const runningOut = forecast.status === "ok"
    ? active
        .map((i) => ({ ...i, days_left: forecast.ingredients.get(i.id)?.days_left ?? null }))
        .filter((i) => willRunOut(i.days_left))
        .sort((x, y) => (x.days_left ?? 0) - (y.days_left ?? 0))
    : [];

  const urgent = expiring.filter((b) => expiryLevel(b.days_left) === "urgent");
  // "Low" is left out for an ingredient that is already red, so it is not listed twice.
  const low = active.filter((i) => isBelowMinimum(i.stock, i.min_level) && !runningOut.some((r) => r.id === i.id));
  const nothingToDo = urgent.length === 0 && low.length === 0 && overRecipe.length === 0 && runningOut.length === 0;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-8 px-6 py-10">
      <header className="flex flex-col gap-1">
        <h1 className="text-3xl font-semibold tracking-tight">Hello, {user.name}</h1>
        <p className="text-muted-foreground">Business day: {formatBusinessDay(today)}</p>
      </header>

      {closing.state === "open" && (
        <Card className="flex flex-row flex-wrap items-center gap-6 px-6 py-5">
          <div className="flex flex-[1_1_16rem] flex-col gap-1">
            <h2 className="text-lg font-semibold">Closing window is open</h2>
            <p className="text-muted-foreground">
              Until {formatClockTime(closing.window_ends_at)}. A reminder, not a lock.
            </p>
          </div>
          {closing.done ? (
            <p className="font-medium text-primary">Sales uploaded and all stock counted. Done for today.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <Status label="Sales upload" done={closing.sales_uploaded}>
                {closing.sales_uploaded ? "Uploaded" : "Not uploaded yet"}
              </Status>
              <Status label="Stock count" done={closing.ingredients_counted >= closing.ingredients_total}>
                {closing.ingredients_counted} of {closing.ingredients_total} counted
              </Status>
              {/* Straight to the job that is still open. */}
              <Link
                href={closing.sales_uploaded ? "/closing/count" : "/closing"}
                className="inline-flex h-11 items-center rounded-lg bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90"
              >
                Continue
              </Link>
            </div>
          )}
        </Card>
      )}

      <section className="flex flex-col gap-3" aria-labelledby="attention">
        <h2 id="attention" className="text-xl font-semibold">
          Needs attention
        </h2>

        {nothingToDo && <p className="text-muted-foreground">Nothing needs attention right now.</p>}

        {runningOut.length > 0 && (
          <AttentionCard tone="urgent" label={`Runs out in under ${RUN_OUT_DAYS} days`} title={plural(runningOut.length, "ingredient", "ingredients") + " out of stock or running out"} href="/inventory" linkText="View in inventory">
            {runningOut.map((i) => (
              <li key={i.id}>
                {capitalise(i.name)}:{" "}
                {Number(i.stock) === 0
                  ? "out of stock"
                  : `lasts ${formatDaysLeft(i.days_left, FORECAST_DAYS, i.stock)} (${formatQuantity(i.stock, i.unit, units)} left)`}
              </li>
            ))}
          </AttentionCard>
        )}

        {urgent.length > 0 && (
          <AttentionCard tone="urgent" label="Expires in 0 to 2 days" title={plural(urgent.length, "batch", "batches") + " to use first"} href="/inventory?filter=expiring" linkText="View in inventory">
            {urgent.map((b) => (
              <li key={b.batch_id}>
                {capitalise(b.name)}, {formatQuantity(b.qty_remaining, b.unit, units)}, {formatExpiresIn(b.days_left)}
              </li>
            ))}
          </AttentionCard>
        )}

        {low.length > 0 && (
          <AttentionCard tone="warning" label="Below minimum" title={plural(low.length, "ingredient", "ingredients") + " running low"} href="/inventory?filter=low" linkText="View in inventory">
            {low.map((i) => (
              <li key={i.id}>
                {capitalise(i.name)}: {formatQuantity(i.stock, i.unit, units)} left, minimum{" "}
                {formatQuantity(i.min_level ?? "0", i.unit, units)}
              </li>
            ))}
          </AttentionCard>
        )}

        {overRecipe.length > 0 && (
          <AttentionCard
            tone="warning"
            label={`More than ${OVER_RECIPE_LIMIT_PERCENT}% over the recipe`}
            title={plural(new Set(overRecipe.map((l) => l.menu_item_id)).size, "dish uses", "dishes use") + " more than the recipe"}
            href="/menu"
            linkText="View menu"
          >
            {overRecipe.map((l) => (
              <li key={`${l.menu_item_id}-${l.ingredient_id}`}>
                {l.dish}: {l.ingredient} +{l.over_percent}% ({formatQuantity(l.learned_qty, l.unit, units)} instead of{" "}
                {formatQuantity(l.manual_qty, l.unit, units)})
              </li>
            ))}
          </AttentionCard>
        )}

        {/* Without a forecast, "will run out" cannot be checked: say so, never stay silent. */}
        {forecast.status !== "ok" && <p className="text-sm text-muted-foreground">{forecastNote(forecast, formatShortDate)}</p>}
      </section>

      {/* Big buttons to each part. */}
      <nav aria-label="Parts of Mise" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link href="/menu" className="flex min-h-28 flex-col gap-1.5 rounded-xl border bg-card p-6 hover:shadow-sm">
          <span className="text-lg font-semibold">Menu</span>
          <span className="text-muted-foreground">Dishes, recipes and what each one really uses</span>
        </Link>
        <Link href="/inventory" className="flex min-h-28 flex-col gap-1.5 rounded-xl border bg-card p-6 hover:shadow-sm">
          <span className="text-lg font-semibold">Inventory</span>
          <span className="text-muted-foreground">Stock, deliveries, discards and expiry</span>
        </Link>
        <Link href="/closing" className="flex min-h-28 flex-col gap-1.5 rounded-xl border bg-card p-6 hover:shadow-sm">
          <span className="text-lg font-semibold">Daily closing</span>
          <span className="text-muted-foreground">Upload the day&apos;s sales and count the stock</span>
        </Link>
        <Link href="/settings" className="flex min-h-28 flex-col gap-1.5 rounded-xl border bg-card p-6 hover:shadow-sm">
          <span className="text-lg font-semibold">Settings</span>
          <span className="text-muted-foreground">Light or dark colours, opening hours</span>
        </Link>
      </nav>

      {/* Money is for the owner only: staff never get these numbers, not even hidden. */}
      {can(user.role, "viewReports") && (
        <OwnerDashboard
          businessId={user.businessId}
          summary={{ kindParam: (await searchParams).summary, startParam: (await searchParams).start }}
        />
      )}
    </main>
  );
}

function Status({ label, done, children }: { label: string; done: boolean; children: ReactNode }) {
  return (
    <div className="min-w-40 rounded-lg border px-4 py-2.5">
      <div className="text-sm text-muted-foreground">{label}</div>
      <div className={done ? "font-semibold text-primary" : "font-semibold text-warning-foreground"}>{children}</div>
    </div>
  );
}

// One "needs attention" card. Colour is never the only signal: each card also
// has a written label, for people who cannot tell red from orange.
type AttentionProps = { tone: "urgent" | "warning"; label: string; title: string; href?: string; linkText?: string; children: ReactNode };

function AttentionCard({ tone, label, title, href, linkText, children }: AttentionProps) {
  const badge = tone === "urgent" ? "bg-destructive/10 text-destructive" : "bg-warning text-warning-foreground";
  return (
    <Card className="flex flex-row flex-wrap items-start gap-x-5 gap-y-2 px-6 py-5">
      <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge}`}>{label}</span>
      <div className="flex flex-[1_1_24rem] flex-col gap-1.5">
        <h3 className="font-semibold">{title}</h3>
        <ul className="flex flex-col gap-1 text-muted-foreground">{children}</ul>
      </div>
      {href && (
        <Link href={href} className="inline-flex min-h-11 items-center font-medium text-primary hover:underline">
          {linkText}
        </Link>
      )}
    </Card>
  );
}

function plural(n: number, one: string, many: string) {
  return `${n} ${n === 1 ? one : many}`;
}
