import type { Metadata } from "next";
import { Card } from "@/components/ui/card";
import { requirePageUser } from "@/lib/auth/page-guard";
import { can } from "@/lib/auth/permissions";
import { formatBaht, formatDayAndTime, formatShortDate } from "@/lib/format";
import { getClosingStatus } from "@/lib/queries/business";
import { listMenuItems } from "@/lib/queries/menu";
import { listUploads } from "@/lib/queries/uploads";
import { ClosingHeader } from "../_components/closing-header";
import { UploadActions } from "../_components/upload-actions";

export const metadata: Metadata = { title: "Past uploads" };
export const instant = false;

type UploadRow = {
  id: number;
  filename: string;
  period_start: string;
  period_end: string;
  status: "pending" | "imported" | "failed";
  created_at: Date;
  uploaded_by: string;
  sale_rows: number; // count() and sum() of whole numbers arrive as numbers (lib/db.ts)
  items_sold: number;
  revenue: string;
};

const LIMIT = 60; // listUploads returns at most this many, newest days first

// /closing/uploads: the sales files already imported. Everyone sees the list;
// only the owner gets Replace and Delete (the API refuses staff anyway).
export default async function PastUploadsPage() {
  const user = await requirePageUser("viewDashboard");
  const isOwner = can(user.role, "deleteUpload");
  const [status, uploads, menu] = await Promise.all([
    getClosingStatus(user.businessId),
    listUploads(user.businessId) as Promise<UploadRow[]>,
    isOwner ? listMenuItems(user.businessId) : Promise.resolve([]),
  ]);
  const dishes = menu.filter((m) => m.active).map((m) => ({ id: m.id, name: m.name }));

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-6 py-8">
      <ClosingHeader status={status} current="/closing/uploads" />

      <section className="flex flex-col gap-4" aria-labelledby="uploads-title">
        <div className="flex flex-col gap-1">
          <h2 id="uploads-title" className="text-xl font-semibold">
            Past uploads
          </h2>
          <p className="text-sm text-muted-foreground">
            {isOwner
              ? "Replace a file that was wrong (its sales are swapped for the new file's), or delete it with all its sales."
              : "Only the owner can replace or delete an upload. Tell the owner if a file was wrong."}
          </p>
        </div>

        {uploads.length === 0 ? (
          <p className="text-muted-foreground">No sales uploaded yet.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {uploads.map((u) => (
              <li key={u.id}>
                <Card className="gap-3 px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-2">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <h3 className="font-semibold break-all">{u.filename}</h3>
                      <p className="text-sm text-muted-foreground">
                        Uploaded {formatDayAndTime(new Date(u.created_at))} by {u.uploaded_by}
                        {u.status !== "imported" && `, ${u.status}`}
                      </p>
                    </div>
                    <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
                      <Fact label="Days" value={u.period_start === u.period_end ? formatShortDate(u.period_start) : `${formatShortDate(u.period_start)} to ${formatShortDate(u.period_end)}`} />
                      <Fact label="Rows" value={u.sale_rows.toLocaleString("en-US")} />
                      <Fact label="Items sold" value={u.items_sold.toLocaleString("en-US")} />
                      {isOwner && <Fact label="Sales" value={formatBaht(u.revenue)} />}
                    </dl>
                  </div>
                  {isOwner && <UploadActions upload={u} dishes={dishes} />}
                </Card>
              </li>
            ))}
          </ul>
        )}
        {uploads.length >= LIMIT && <p className="text-sm text-muted-foreground">The latest {LIMIT} uploads are shown.</p>}
      </section>
    </main>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-medium tabular-nums">{value}</dd>
    </div>
  );
}
