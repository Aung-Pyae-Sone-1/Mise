import { requireUser, route } from "@/lib/auth/guard";
import { getIngredient, updateIngredient } from "@/lib/queries/ingredients";
import { ingredientPatch } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

export const GET = route(async (_req, ctx: RouteContext<"/api/ingredients/[id]">) => {
  const user = await requireUser("viewDashboard");
  const id = parseId((await ctx.params).id);
  const ingredient = (await getIngredient(user.businessId, id)) ?? notFound();
  return Response.json({ ingredient });
});

// Edit name, cost, levels, or set active = false (soft delete). A cost change is
// written to the audit log, whoever makes it.
export const PATCH = route(async (req, ctx: RouteContext<"/api/ingredients/[id]">) => {
  const user = await requireUser("editInventory");
  const id = parseId((await ctx.params).id);
  const patch = await readBody(req, ingredientPatch);
  const ingredient = (await updateIngredient(user.businessId, user.id, id, patch)) ?? notFound();
  return Response.json({ ingredient });
});
