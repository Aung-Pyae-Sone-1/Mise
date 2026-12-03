import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { applyCutoff, MIN_SHARE } from "@/lib/learning";
import { learnRecipes } from "@/lib/ml";
import { learningInput, MIN_DAYS, saveLearned } from "@/lib/queries/learning";

// Owner only: learn how much of each ingredient every dish really uses, and save
// it as learned_qty next to the owner's own quantities.
export const POST = route(async () => {
  const user = await requireUser("editMenu");
  const input = await learningInput(user.businessId);
  if (input.usage.length === 0) {
    throw new HttpError(422, `Not enough history yet: every ingredient needs ${MIN_DAYS} days of counts and sales`, {
      skipped: input.skipped,
    });
  }

  const result = await learnRecipes(input.usage, input.sales);
  const kept = applyCutoff(result.recipes, input.usage, input.sales);
  const saved = await saveLearned(user.businessId, kept);

  return Response.json({
    saved,
    learned: result.recipes.length, // before the cutoff
    min_share_pct: MIN_SHARE * 100,
    skipped_ingredients: input.skipped,
    dropped_days: input.dropped,
    fits: result.fits,
  });
});
