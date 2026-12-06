import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth/page-guard";
import { capitalise, formatClockTime } from "@/lib/format";
import { getClosingStatus } from "@/lib/queries/business";
import { listIngredients } from "@/lib/queries/ingredients";
import { listCountsOnDay } from "@/lib/queries/stock";
import { getUnitChoice } from "@/lib/unit-choice";
import { formatQuantity } from "@/lib/units";
import { ClosingHeader } from "../_components/closing-header";
import { CountList } from "../_components/count-list";

export const metadata: Metadata = { title: "Count stock" };
export const instant = false;

// /closing/count, step 2 of the daily closing: count what is really on the shelf.
// Every active ingredient in one list. The recorded stock is NOT shown before
// counting: a count that starts from the expected number tends to copy it.
export default async function CountPage() {
  const user = await requirePageUser("editInventory");
  const status = await getClosingStatus(user.businessId);
  const [ingredients, counts, units] = await Promise.all([
    listIngredients(user.businessId, status.business_day),
    listCountsOnDay(user.businessId, status.business_day),
    getUnitChoice(),
  ]);
  const countedToday = new Map(counts.map((c) => [c.ingredient_id, c]));

  const rows = ingredients
    .filter((i) => i.active) // switched-off ingredients are not counted (the API refuses them too)
    .map((i) => {
      const c = countedToday.get(i.id);
      return {
        id: i.id,
        name: capitalise(i.name),
        unit: i.unit,
        today: c ? `${formatQuantity(c.counted_qty, i.unit, units)} at ${formatClockTime(new Date(c.counted_at))}${c.counted_by ? `, ${c.counted_by}` : ""}` : null,
      };
    });

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <ClosingHeader status={status} current="/closing/count" />

      <section className="flex flex-col gap-4" aria-labelledby="count-title">
        <div className="flex flex-col gap-1">
          <h2 id="count-title" className="text-xl font-semibold">
            Count stock
          </h2>
          <p className="rounded-lg bg-warning-soft px-4 py-2.5 font-medium text-warning-foreground">
            Count what is really on the shelf. Do not count expired food: Mise writes it off by itself.
          </p>
          <p className="text-sm text-muted-foreground">
            Fill in what you counted and save. You can save part of the list now and the rest later. Counting an ingredient again
            today is fine: the newer count corrects the stock again.
          </p>
        </div>
        {rows.length === 0 ? (
          <p className="text-muted-foreground">There are no ingredients to count. Add them on the Inventory page.</p>
        ) : (
          <CountList rows={rows} units={units} />
        )}
      </section>
    </main>
  );
}
