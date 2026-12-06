import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { getClosingStatus } from "@/lib/queries/business";
import { listMenuItems } from "@/lib/queries/menu";
import { ClosingHeader } from "./_components/closing-header";
import { SalesUpload } from "./_components/sales-upload";

export const metadata: Metadata = { title: "Daily closing" };
export const instant = false;

// /closing, step 1 of the daily closing: upload the day's sales.
// Owner and staff. The page only gives the browser what it needs (the dishes on
// the menu, for matching names); checking and saving happen in the API routes.
export default async function ClosingSalesPage() {
  const user = await requirePageUser("uploadSales");
  const [status, menu] = await Promise.all([getClosingStatus(user.businessId), listMenuItems(user.businessId)]);
  // Only dishes still on the menu can be matched (the server allows no others).
  const dishes = menu.filter((m) => m.active).map((m) => ({ id: m.id, name: m.name }));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <ClosingHeader status={status} current="/closing" />

      <div className="flex flex-wrap items-start gap-6">
        <section className="flex min-w-0 flex-[999_1_36rem] flex-col gap-4" aria-labelledby="upload-title">
          <h2 id="upload-title" className="text-xl font-semibold">
            Upload sales
          </h2>
          <SalesUpload dishes={dishes} />
        </section>

        <aside className="flex-[1_1_18rem]">
          <Card className="gap-2 px-5 py-5 text-sm">
            <h2 className="text-base font-semibold">How it works</h2>
            <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-muted-foreground">
              <li>Export the day&apos;s sales from the till as a CSV file.</li>
              <li>Choose it here. Mise checks every row and shows a preview. Nothing is saved yet.</li>
              <li>If a name is not on the menu, choose the dish it means.</li>
              <li>Import. All rows are saved together, or none.</li>
            </ol>
            <p className="text-muted-foreground">
              Names with commas need quotes, for example <code>&quot;House Red, glass&quot;</code>.
            </p>
          </Card>
        </aside>
      </div>
    </main>
  );
}
