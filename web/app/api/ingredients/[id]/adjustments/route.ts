import { requireUser, route } from "@/lib/auth/guard";
import { listAdjustments, recordDiscardOrLoss } from "@/lib/queries/stock";
import { discardOrLoss } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

type Ctx = RouteContext<"/api/ingredients/[id]/adjustments">;

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser("viewDashboard");
  const adjustments = (await listAdjustments(user.businessId, parseId((await ctx.params).id))) ?? notFound();
  return Response.json({ adjustments });
});

// Stock thrown away (discard) or lost (spilled, stolen, fridge failure).
export const POST = route(async (req, ctx: Ctx) => {
  const user = await requireUser("recordDiscard");
  const id = parseId((await ctx.params).id);
  const input = await readBody(req, discardOrLoss);
  return Response.json({ adjustment: await recordDiscardOrLoss(user.businessId, user.id, id, input) }, { status: 201 });
});
