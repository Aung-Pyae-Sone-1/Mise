import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { PeriodSwitch, periodText } from "@/components/period-switch";
import { capitalise, formatBaht } from "@/lib/format";
import type { PeriodDays } from "@/lib/period";
import type { DishPeriod, MenuItemCost } from "@/lib/queries/costs";
import type { Period } from "@/lib/queries/periods";
import { formatQuantity, type UnitChoice } from "@/lib/units";

// The owner's "Cost and margin" card on the dish page (feature 6).
// Left: one serving. Right: what the dish sold and used in the chosen period.
// A server component: it only shows numbers the page has already read.
type Props = {
  dishId: number;
  cost: MenuItemCost;
  anyLearned: boolean; // has recipe learning found a real amount for any line?
  days: PeriodDays;
  period: Period | null; // null: no sales uploaded yet
  sold: DishPeriod | null;
  units: UnitChoice;
};

export function CostCard({ dishId, cost, anyLearned, days, period, sold, units }: Props) {
  return (
    <Card className="gap-0 py-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 pt-5 pb-3">
        <h2 className="text-lg font-semibold">Cost and margin</h2>
        <PeriodSwitch href={`/menu/${dishId}`} current={days} />
      </div>

      <div className="flex flex-wrap gap-x-10 gap-y-6 border-t px-5 py-5">
        <section className="flex flex-[1_1_18rem] flex-col gap-2" aria-labelledby="per-serving">
          <h3 id="per-serving" className="font-semibold">One serving</h3>
          <PerServing cost={cost} anyLearned={anyLearned} />
        </section>

        <section className="flex flex-[1_1_22rem] flex-col gap-2" aria-labelledby="in-period">
          <h3 id="in-period" className="font-semibold">
            {period ? `Last ${days} days: ${periodText(period)}` : `Last ${days} days`}
          </h3>
          {!period || !sold ? (
            <p className="text-muted-foreground">No sales uploaded yet.</p>
          ) : (
            <InPeriod sold={sold} units={units} />
          )}
        </section>
      </div>
    </Card>
  );
}

function PerServing({ cost, anyLearned }: { cost: MenuItemCost; anyLearned: boolean }) {
  if (cost.recipe_lines === 0) return <p className="text-muted-foreground">No recipe yet, so there is no cost to show.</p>;
  if (cost.missing_cost.length > 0) {
    return (
      <p className="rounded-lg border border-warning-border bg-warning-soft px-4 py-3 text-warning-foreground">
        Cost unknown: {cost.missing_cost.map(capitalise).join(", ")} {cost.missing_cost.length === 1 ? "has" : "have"} no cost
        per unit. Set it on the Inventory page.
      </p>
    );
  }
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <Row label="Price">{formatBaht(cost.price)}</Row>
        <Row label="Recipe cost">{cost.recipe_cost === null ? <Quiet>No typed-in recipe</Quiet> : formatBaht(cost.recipe_cost)}</Row>
        <Row label="Real cost">{formatBaht(cost.real_cost ?? "0")}</Row>
        <Row label="Margin">
          <span className="font-semibold">{formatBaht(cost.margin ?? "0")}</span>
          {cost.margin_percent !== null && <Quiet> ({cost.margin_percent}% of the price)</Quiet>}
        </Row>
      </dl>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Recipe cost uses the typed-in amounts. Real cost uses what recipe learning found the kitchen really uses, and the
        typed-in amount where it found nothing. Margin = price − real cost.
        {!anyLearned && " Recipe learning has not found real amounts for this dish yet, so both costs are the same."}
      </p>
    </>
  );
}

function InPeriod({ sold, units }: { sold: DishPeriod; units: UnitChoice }) {
  if (sold.servings === 0) return <p className="text-muted-foreground">Not sold in this period.</p>;
  return (
    <>
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5">
        <Row label="Servings sold">{sold.servings}</Row>
        <Row label="Sales">{formatBaht(sold.sales)}</Row>
        <Row label="Over-use">{overUseText(sold.over_use_cost)}</Row>
      </dl>
      <h4 className="pt-2 text-sm font-medium text-muted-foreground">Ingredients used (estimated)</h4>
      <ul className="flex flex-col gap-0.5">
        {sold.used.map((u) => (
          <li key={u.ingredient_id} className="flex justify-between gap-4 tabular-nums">
            <span>{capitalise(u.ingredient)}</span>
            <span>{formatQuantity(u.qty, u.unit, units)}</span>
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted-foreground">Estimated = servings sold × the real amount per serving.</p>
    </>
  );
}

// Over-use in baht, in words, with its sign kept (raw numbers, plan section 2).
function overUseText(amount: string | null): ReactNode {
  if (amount === null) return <Quiet>Unknown (a cost per unit is missing)</Quiet>;
  if (/^-?0(\.0+)?$/.test(amount)) return "Same as the recipe";
  if (amount.startsWith("-")) return `${formatBaht(amount.slice(1))} less than the recipe`;
  return <span className="font-semibold">{formatBaht(amount)} more than the recipe</span>;
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right tabular-nums">{children}</dd>
    </>
  );
}

function Quiet({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}
