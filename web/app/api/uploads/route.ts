import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { importSales, listUploads, prepareUpload } from "@/lib/queries/uploads";
import { writeNewestDaySummary } from "@/lib/sales-summary";
import { salesUpload, UPLOAD_MAX_BYTES } from "@/lib/schemas";
import { readBody } from "@/lib/validate";

export const GET = route(async () => {
  const user = await requireUser("viewDashboard");
  return Response.json({ uploads: await listUploads(user.businessId) });
});

// Step 2 of an upload: the same file again, with the chosen matches.
// Everything is checked again here: the preview's answer came back through the
// browser, and anything from the browser can be changed.
export const POST = route(async (req) => {
  const user = await requireUser("uploadSales");
  const { filename, csv, matches } = await readBody(req, salesUpload, UPLOAD_MAX_BYTES);
  const prepared = await prepareUpload(user.businessId, csv, matches);
  if (!prepared.ok) throw new HttpError(400, "The file needs fixing first", prepared.preview);

  const upload = await importSales(user.businessId, user.id, filename, prepared.rows, prepared.itemIds as number[]);
  // The sales are saved. If this file holds the newest day, write that day's
  // summary for the owner (it never fails the upload).
  await writeNewestDaySummary(user.businessId, upload);
  return Response.json({ upload, preview: prepared.preview }, { status: 201 });
});
