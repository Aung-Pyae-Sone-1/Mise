import { HttpError, requireUser, route } from "@/lib/auth/guard";
import { toCsvLine } from "@/lib/csv";
import { currentBusinessDay } from "@/lib/queries/business";
import { sampleSalesForDay } from "@/lib/queries/uploads";

// A sales file for today, to try the upload (owner and staff: both upload).
// It is a download, not data for a page: a plain CSV file, the same format the
// upload reads (date, item_name, quantity). Never cached: "today" changes.
export const GET = route(async () => {
  const user = await requireUser("uploadSales");
  const day = await currentBusinessDay(user.businessId);
  const sample = await sampleSalesForDay(user.businessId, day);
  if (!sample) throw new HttpError(404, "There are no earlier sales of dishes on the menu to make a sample from");

  const lines = [
    toCsvLine(["date", "item_name", "quantity"]),
    ...sample.rows.map((r) => toCsvLine([day, r.name, r.quantity])),
  ];
  return new Response(lines.join("\n") + "\n", {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sales_${day}.csv"`,
      "cache-control": "no-store",
    },
  });
});
