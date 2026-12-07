import type { Metadata } from "next";
import Link from "next/link";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/auth/permissions";
import { capitalise, formatBaht } from "@/lib/format";
import { listMenuCosts, type MenuItemCost } from "@/lib/queries/costs";
import { listMenuItems, listOverRecipe, OVER_RECIPE_LIMIT_PERCENT, recipeLineCounts } from "@/lib/queries/menu";
import { AddDishForm } from "./_components/add-dish-form";

export const metadata: Metadata = { title: "Menu" };
export const instant = false;

// /menu: every dish with its price, and a mark on dishes that really use more
// than their recipe. Owner and staff can view; only the owner sees "Add dish"
// and the margin column (money reports are owner only: viewReports).
export default async function MenuPage() {
  const user = await requirePageUser("viewDashboard");
  const isOwner = user.role === "owner";
  const showMargin = can(user.role, "viewReports");
  const [dishes, counts, over, costs] = await Promise.all([
    listMenuItems(user.businessId),
    recipeLineCounts(user.businessId),
    listOverRecipe(user.businessId),
    showMargin ? listMenuCosts(user.businessId) : Promise.resolve(new Map<number, MenuItemCost>()),
  ]);

  // dish id -> "pancetta +18.0%" lines, from the same query as the home page
  const overByDish = new Map<number, string[]>();
  for (const l of over) {
    overByDish.set(l.menu_item_id, [...(overByDish.get(l.menu_item_id) ?? []), `${l.ingredient} +${l.over_percent}%`]);
  }
  const onMenu = dishes.filter((d) => d.active);
  const offMenu = dishes.filter((d) => !d.active);

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-10">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">Menu</h1>
          <p className="text-muted-foreground">{onMenu.length} dishes on the menu.</p>
        </div>
        {isOwner && <AddDishForm />}
      </header>

      {!isOwner && (
        <p className="rounded-lg border bg-card px-4 py-3">You can view the menu and recipes. Only the owner can change them.</p>
      )}

      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full min-w-[640px] border-collapse text-left">
          <thead>
            <tr className="border-b text-sm text-muted-foreground">
              <th scope="col" className="px-5 py-3 font-medium">Dish</th>
              <th scope="col" className="px-5 py-3 text-right font-medium">Price</th>
              {showMargin && <th scope="col" className="px-5 py-3 text-right font-medium">Margin</th>}
              <th scope="col" className="px-5 py-3 text-right font-medium">Ingredients</th>
              <th scope="col" className="px-5 py-3 font-medium">Recipe check</th>
            </tr>
          </thead>
          <tbody>
            {onMenu.map((d) => {
              const lines = overByDish.get(d.id);
              return (
                <tr key={d.id} className="border-b last:border-b-0 hover:bg-muted/50">
                  <td className="px-5 py-3">
                    <Link href={`/menu/${d.id}`} className="font-medium underline-offset-4 hover:underline">
                      {d.name}
                    </Link>
                  </td>
                  <td className="px-5 py-3 text-right tabular-nums">{formatBaht(d.price)}</td>
                  {showMargin && <td className="px-5 py-3 text-right tabular-nums">{marginText(costs.get(d.id))}</td>}
                  <td className="px-5 py-3 text-right text-muted-foreground tabular-nums">{counts.get(d.id)?.manual ?? 0}</td>
                  <td className="px-5 py-3">
                    {lines ? (
                      <span className="rounded-full bg-warning px-2.5 py-0.5 text-sm font-medium text-warning-foreground">
                        Uses more: {capitalise(lines.join(", "))}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">No problem found</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {onMenu.length === 0 && <p className="px-5 py-8 text-center text-muted-foreground">No dishes yet.</p>}
      </div>
      <p className="text-sm text-muted-foreground">
        “Uses more” means recipe learning found more than {OVER_RECIPE_LIMIT_PERCENT}% above the recipe for that ingredient.
        {showMargin && " Margin = price − the real cost of one serving (details on each dish)."}
      </p>

      {offMenu.length > 0 && (
        <section className="flex flex-col gap-2" aria-labelledby="off-menu">
          <h2 id="off-menu" className="text-lg font-semibold">Taken off the menu</h2>
          <ul className="flex flex-wrap gap-x-5 gap-y-1">
            {offMenu.map((d) => (
              <li key={d.id}>
                <Link href={`/menu/${d.id}`} className="text-muted-foreground underline-offset-4 hover:underline">
                  {d.name}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

// "฿353 (88.3%)", or why there is no margin to show.
function marginText(cost: MenuItemCost | undefined) {
  if (!cost || cost.recipe_lines === 0) return <span className="text-muted-foreground">No recipe</span>;
  if (cost.margin === null) return <span className="text-muted-foreground">Cost unknown</span>;
  return (
    <>
      {formatBaht(cost.margin)}
      {cost.margin_percent !== null && <span className="text-muted-foreground"> ({cost.margin_percent}%)</span>}
    </>
  );
}
