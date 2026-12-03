import { requireUser, route } from "@/lib/auth/guard";
import { removeRecipeQty, setRecipeQty } from "@/lib/queries/menu";
import { recipeQty } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

type Ctx = RouteContext<"/api/menu-items/[id]/recipe/[ingredientId]">;

// PUT = "make it so": adds the line, or changes it if it already exists.
export const PUT = route(async (req, ctx: Ctx) => {
  const user = await requireUser("editMenu");
  const params = await ctx.params;
  const menuItemId = parseId(params.id);
  const ingredientId = parseId(params.ingredientId);
  const { manual_qty } = await readBody(req, recipeQty);
  const line = (await setRecipeQty(user.businessId, menuItemId, ingredientId, manual_qty)) ?? notFound();
  return Response.json({ line });
});

export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser("editMenu");
  const params = await ctx.params;
  const removed = await removeRecipeQty(user.businessId, parseId(params.id), parseId(params.ingredientId));
  if (!removed) notFound();
  return new Response(null, { status: 204 });
});
