import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { deleteBatch } from "@/lib/queries/batches";
import { currentBusinessDay } from "@/lib/queries/business";
import { notFound, parseId } from "@/lib/validate";

// Undo a delivery entered by mistake: same business day only, and only while untouched.
export const DELETE = route(async (_req, ctx: RouteContext<"/api/batches/[id]">) => {
  const user = await requireUser("editInventory");
  const id = parseId((await ctx.params).id);
  const result = await deleteBatch(user.businessId, id, await currentBusinessDay(user.businessId));
  if (result === "not_found") notFound();
  if (result === "locked") {
    throw new HttpError(409, "Only a delivery from today that has not been used can be deleted");
  }
  return new Response(null, { status: 204 });
});
