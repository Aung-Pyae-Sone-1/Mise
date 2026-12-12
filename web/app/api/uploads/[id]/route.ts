import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { deleteUpload, getUpload, importSales, prepareUpload } from "@/lib/queries/uploads";
import { writeNewestDaySummary } from "@/lib/sales-summary";
import { salesUpload, UPLOAD_MAX_BYTES } from "@/lib/schemas";
import { notFound, parseId, readBody } from "@/lib/validate";

type Ctx = RouteContext<"/api/uploads/[id]">;

export const GET = route(async (_req, ctx: Ctx) => {
  const user = await requireUser("viewDashboard");
  const upload = (await getUpload(user.businessId, parseId((await ctx.params).id))) ?? notFound();
  return Response.json({ upload });
});

// Owner only: replace an upload's sales with a corrected file (same upload id).
export const PUT = route(async (req, ctx: Ctx) => {
  const user = await requireUser("deleteUpload");
  const id = parseId((await ctx.params).id);
  if (!(await getUpload(user.businessId, id))) notFound();
  const { filename, csv, matches } = await readBody(req, salesUpload, UPLOAD_MAX_BYTES);
  const prepared = await prepareUpload(user.businessId, csv, matches, id);
  if (!prepared.ok) throw new HttpError(400, "The file needs fixing first", prepared.preview);

  const upload = await importSales(user.businessId, user.id, filename, prepared.rows, prepared.itemIds as number[], id);
  await writeNewestDaySummary(user.businessId, upload); // the newest day's numbers may have changed
  return Response.json({ upload, preview: prepared.preview });
});

// Owner only: delete an upload and all its sales.
export const DELETE = route(async (_req, ctx: Ctx) => {
  const user = await requireUser("deleteUpload");
  if (!(await deleteUpload(user.businessId, user.id, parseId((await ctx.params).id)))) notFound();
  return new Response(null, { status: 204 });
});
