import { requireUser, route } from "@/lib/auth/guard";
import { getMenuItem, updateMenuItem } from "@/lib/queries/menu";
import { menuItemPatch } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

export const GET = route(async (_req, ctx: RouteContext<"/api/menu-items/[id]">) => {
  const user = await requireUser("viewDashboard");
  const id = parseId((await ctx.params).id);
  const menuItem = (await getMenuItem(user.businessId, id)) ?? notFound();
  return Response.json({ menuItem });
});

// Edit name or price, or set active = false (soft delete). Old sales keep the
// price they were sold at (sales.unit_price), so a price change never rewrites history.
export const PATCH = route(async (req, ctx: RouteContext<"/api/menu-items/[id]">) => {
  const user = await requireUser("editMenu");
  const id = parseId((await ctx.params).id);
  const patch = await readBody(req, menuItemPatch);
  const menuItem = (await updateMenuItem(user.businessId, user.id, id, patch)) ?? notFound();
  return Response.json({ menuItem });
});
