import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { createBatch, listBatches } from "@/lib/queries/batches";
import { currentBusinessDay } from "@/lib/queries/business";
import { batchCreate } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

export const GET = route(async (_req, ctx: RouteContext<"/api/ingredients/[id]/batches">) => {
  const user = await requireUser("viewDashboard");
  const id = parseId((await ctx.params).id);
  const batches = (await listBatches(user.businessId, id)) ?? notFound();
  return Response.json({ batches });
});

// Record a delivery.
export const POST = route(async (req, ctx: RouteContext<"/api/ingredients/[id]/batches">) => {
  const user = await requireUser("editInventory");
  const id = parseId((await ctx.params).id);
  const input = await readBody(req, batchCreate);

  const today = await currentBusinessDay(user.businessId);
  const receivedAt = input.received_at ?? today;
  // "YYYY-MM-DD" strings sort like dates, so > compares them correctly.
  if (receivedAt > today) {
    throw new HttpError(400, "Invalid input", { received_at: "cannot be in the future" });
  }

  const batch = (await createBatch(user.businessId, id, { ...input, received_at: receivedAt })) ?? notFound();
  return Response.json({ batch }, { status: 201 });
});
