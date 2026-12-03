import { requireUser, route } from "@/lib/auth/guard";
import { listCounts, recordCount } from "@/lib/queries/stock";
import { stockCount } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

type Ctx = RouteContext<"/api/ingredients/[id]/counts">;

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser("viewDashboard");
  const counts = (await listCounts(user.businessId, parseId((await ctx.params).id))) ?? notFound();
  return Response.json({ counts });
});

// Record what is really on the shelf (expired food not included).
// If it differs from the records, a correction is made in the same transaction.
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser("editInventory");
  const id = parseId((await ctx.params).id);
  const { counted_qty } = await readBody(req, stockCount);
  return Response.json({ count: await recordCount(user.businessId, user.id, id, counted_qty) }, { status: 201 });
});
