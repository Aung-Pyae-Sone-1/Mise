import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { findSummaryPeriod } from "@/lib/queries/summaries";
import { writeSummary } from "@/lib/sales-summary";
import { summaryRequest } from "@/lib/schemas";
import { notFound, readBody } from "@/lib/validate";

// Owner only: write the summary of one period (the newest day, a finished week
// or a finished month). Summaries hold sales in baht, so staff get 403.
// 201: a summary was written (by Claude or the template).
// 200: Claude's summary existed already; it is returned and nothing is spent.
// 404: not a period this business may summarise (also another business's).
// 409: the sales changed while it was being written; nothing was saved.
export const POST = route(async (req) => {
  const user = await requireUser("viewReports");
  const { kind, start } = await readBody(req, summaryRequest);
  const period = (await findSummaryPeriod(user.businessId, kind, start)) ?? notFound();

  const result = await writeSummary(user.businessId, period);
  if (result.status === "sales_changed") {
    throw new HttpError(409, "The sales changed while the summary was being written. Try again.");
  }
  return Response.json({ summary: result.summary }, { status: result.status === "written" ? 201 : 200 });
});
