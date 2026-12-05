import { requireUser, route } from "@/lib/auth/guard";
import { listOverRecipe, OVER_RECIPE_LIMIT_PERCENT } from "@/lib/queries/menu";

// Dishes that use more than their recipe, for the whole menu in one request.
// Owner and staff may read it (viewDashboard); the home page shows it to the
// owner only, because only the owner can change recipes.
export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  return Response.json({ limit_percent: OVER_RECIPE_LIMIT_PERCENT, lines: await listOverRecipe(user.businessId) });
});
