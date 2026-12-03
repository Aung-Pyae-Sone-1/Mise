import { requireUser, route } from "@/lib/auth/guard";
import { prepareUpload } from "@/lib/queries/uploads";
import { salesUpload, UPLOAD_MAX_BYTES } from "@/lib/schemas";
import { readBody } from "@/lib/validate";

// Step 1 of an upload: check the file and show what would be imported.
// Nothing is saved. The screen shows errors and asks about unknown item names.
export const POST = route(async (req) => {
  const user = await requireUser("uploadSales");
  const { csv, matches } = await readBody(req, salesUpload, UPLOAD_MAX_BYTES);
  const { ok, preview } = await prepareUpload(user.businessId, csv, matches);
  return Response.json({ ok, preview });
});
