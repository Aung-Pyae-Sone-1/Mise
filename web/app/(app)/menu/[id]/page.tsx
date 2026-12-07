import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/auth/permissions";
import { capitalise, formatBaht } from "@/lib/format";
import { parsePeriodDays } from "@/lib/period";
import { currentBusinessDay } from "@/lib/queries/business";
import { getDishPeriod, getMenuItemCost } from "@/lib/queries/costs";
import { listIngredients } from "@/lib/queries/ingredients";
import { getMenuItem, getRecipe, OVER_RECIPE_LIMIT_PERCENT } from "@/lib/queries/menu";
import { reportPeriod } from "@/lib/queries/periods";
import { getUnitChoice } from "@/lib/unit-choice";
import { formatQuantity, toChosenAmount, unitLabel } from "@/lib/units";
import { AddRecipeLine } from "./_components/add-recipe-line";
import { CostCard } from "./_components/cost-card";
import { DishForm } from "./_components/dish-form";
import { RecipeLineActions } from "./_components/recipe-line-actions";
import { RunLearning } from "./_components/run-learning";

export const metadata: Metadata = { title: "Dish" };
export const instant = false;

// /menu/[id]: one dish. Its recipe per serving next to what the kitchen really
// uses (learned from stock and sales). The owner edits it; staff read it.
export default async function DishPage({ params, searchParams }: PageProps<"/menu/[id]">) {
  const user = await requirePageUser("viewDashboard");
  const isOwner = user.role === "owner";
  const { id: raw } = await params;
  if (!/^[1-9]\d{0,14}$/.test(raw)) notFound();
  const id = Number(raw);

  const units = await getUnitChoice();
  const [dish, recipe] = await Promise.all([getMenuItem(user.businessId, id), getRecipe(user.businessId, id)]);
  if (!dish || !recipe) notFound(); // also when the dish belongs to another business

  // For "Add ingredient": active ingredients that have no recipe amount yet.
  // A line that only has a learned amount can still get one.
  const typed = new Set(recipe.filter((l) => l.manual_qty !== null).map((l) => l.ingredient_id));
  const addable = isOwner
    ? (await listIngredients(user.businessId, await currentBusinessDay(user.businessId)))
        .filter((i) => i.active && !typed.has(i.id))
        .map((i) => ({ id: i.id, name: capitalise(i.name), unit: i.unit }))
    : [];
  const overLines = recipe.filter((l) => l.over_recipe);

  // Cost and margin: money reports are for the owner only (viewReports).
  // Staff never get these numbers, because they are never even read for them.
  const days = parsePeriodDays((await searchParams).days);
  const showMoney = can(user.role, "viewReports");
  const [cost, period] = showMoney
    ? await Promise.all([getMenuItemCost(user.businessId, id), reportPeriod(user.businessId, days)])
    : [null, null];
  const sold = period ? await getDishPeriod(user.businessId, id, period) : null;

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <Link href="/menu" className="w-fit py-2 text-sm text-primary hover:underline">
        Back to menu
      </Link>

      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-3xl font-semibold tracking-tight">{dish.name}</h1>
            {!dish.active && <Badge variant="secondary">Off the menu</Badge>}
          </div>
          <p className="text-muted-foreground">{formatBaht(dish.price)} per serving</p>
        </div>
        {isOwner && <RunLearning />}
      </header>

      {overLines.length > 0 && (
        <div className="flex flex-col gap-1 rounded-xl border border-warning-border bg-warning-soft px-5 py-4 text-warning-foreground">
          <strong>Uses more than its recipe</strong>
          {overLines.map((l) => (
            <span key={l.ingredient_id}>
              {capitalise(l.ingredient)}: the kitchen uses about {formatQuantity(l.learned_qty ?? "0", l.unit, units)} per serving;
              the recipe says {formatQuantity(l.manual_qty ?? "0", l.unit, units)} (+{l.diff_percent}%).
            </span>
          ))}
        </div>
      )}

      {cost && (
        <CostCard
          dishId={id}
          cost={cost}
          anyLearned={recipe.some((l) => l.learned_qty !== null)}
          days={days}
          period={period}
          sold={sold}
          units={units}
        />
      )}

      <div className="flex flex-wrap items-start gap-6">
        <Card className="min-w-0 flex-[999_1_36rem] gap-0 py-0">
          <h2 className="px-5 pt-5 pb-3 text-lg font-semibold">Recipe per serving</h2>
          {recipe.length === 0 ? (
            <p className="px-5 pb-5 text-muted-foreground">No ingredients yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left">
                <thead>
                  <tr className="border-y text-sm text-muted-foreground">
                    <th scope="col" className="px-5 py-2.5 font-medium">Ingredient</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Recipe</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Learned</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Difference</th>
                    {isOwner && <th scope="col" className="px-5 py-2.5"><span className="sr-only">Actions</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {recipe.map((l) => (
                    <tr key={l.ingredient_id} className="border-b last:border-b-0">
                      <td className="px-5 py-3 font-medium">{capitalise(l.ingredient)}</td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {l.manual_qty === null ? <span className="text-muted-foreground">Not set</span> : formatQuantity(l.manual_qty, l.unit, units)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {l.learned_qty === null ? <span className="text-muted-foreground">Not learned</span> : formatQuantity(l.learned_qty, l.unit, units)}
                      </td>
                      <td className="px-5 py-3 text-right tabular-nums">
                        {l.diff_percent === null ? (
                          <span className="text-muted-foreground">–</span>
                        ) : l.over_recipe ? (
                          <span className="rounded-full bg-warning px-2.5 py-0.5 text-sm font-medium text-warning-foreground">+{l.diff_percent}%</span>
                        ) : (
                          <span className="text-muted-foreground">{l.diff_percent.startsWith("-") ? l.diff_percent : `+${l.diff_percent}`}%</span>
                        )}
                      </td>
                      {isOwner && (
                        <td className="px-5 py-1.5 text-right">
                          <RecipeLineActions
                            dishId={id}
                            ingredientId={l.ingredient_id}
                            unit={l.unit}
                            units={units}
                            current={l.manual_qty === null ? "" : toChosenAmount(l.manual_qty, l.unit, units)}
                            unitText={unitLabel(l.unit, units)}
                          />
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="border-t px-5 py-3 text-sm leading-relaxed text-muted-foreground">
            Learned = what stock counts and sales show the kitchen really uses. “Not learned” means the data could not tell.
            A difference of more than {OVER_RECIPE_LIMIT_PERCENT}% is marked.
          </p>
        </Card>

        {isOwner ? (
          <aside className="flex flex-[1_1_20rem] flex-col gap-6" aria-label="Edit dish">
            <AddRecipeLine dishId={id} ingredients={addable} units={units} />
            <DishForm dishId={id} initial={{ name: dish.name, price: dish.price, active: dish.active }} />
          </aside>
        ) : (
          <p className="flex-[1_1_20rem] text-muted-foreground">Read only. Tell the owner if a recipe looks wrong.</p>
        )}
      </div>
    </main>
  );
}
