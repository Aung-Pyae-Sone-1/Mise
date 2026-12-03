import { requireUser, route } from "@/lib/auth/guard";
import { getRecipe } from "@/lib/queries/menu";
import { notFound, parseId } from "@/lib/validate";

export const GET = route(async (_req, ctx: RouteContext<"/api/menu-items/[id]/recipe">) => {
  const user = await requireUser("viewDashboard");
  const id = parseId((await ctx.params).id);
  const recipe = (await getRecipe(user.businessId, id)) ?? notFound();
  return Response.json({ recipe });
});
