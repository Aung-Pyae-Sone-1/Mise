// The noise cutoff for learned recipe quantities (plan section 2). Pure: no database.
//
// Recipe learning returns a quantity for every dish and ingredient pair that is not
// exactly 0, so it also returns noise such as "Americano uses 0.03 beer".
// A fixed minimum cannot separate them, because units differ (12 ml of wine can be
// noise, 1 egg is real). Instead we ask: what share of this ingredient's use does
// this dish explain?
//
//   share = (quantity per serving x servings sold) / ingredient actually used
//
// On the demo data, real recipe lines explain 8.6% or more, noise 1.7% or less.

export const MIN_SHARE = 0.05; // keep a learned quantity only if the dish explains 5% or more

export type Learned = { ingredient_id: number; menu_item_id: number; qty: number };
export type UsageRow = { ingredient_id: number; day: string; actual_use: number };
export type SalesRow = { menu_item_id: number; day: string; qty: number };

export function applyCutoff(learned: Learned[], usage: UsageRow[], sales: SalesRow[], minShare = MIN_SHARE) {
  // the days each ingredient was learned from
  const daysOf = new Map<number, Set<string>>();
  const used = new Map<number, number>();
  for (const u of usage) {
    if (!daysOf.has(u.ingredient_id)) daysOf.set(u.ingredient_id, new Set());
    daysOf.get(u.ingredient_id)!.add(u.day);
    used.set(u.ingredient_id, (used.get(u.ingredient_id) ?? 0) + u.actual_use);
  }

  return learned
    .map((l) => {
      const days = daysOf.get(l.ingredient_id) ?? new Set<string>();
      const sold = sales
        .filter((s) => s.menu_item_id === l.menu_item_id && days.has(s.day))
        .reduce((sum, s) => sum + s.qty, 0);
      const total = used.get(l.ingredient_id) ?? 0;
      return { ...l, share: total > 0 ? (l.qty * sold) / total : 0 };
    })
    .filter((l) => l.share >= minShare);
}
