"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type DragEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { sendJson } from "@/lib/api-client";
import { formatShortDate } from "@/lib/format";

// The sales upload, in the browser. Two calls to the server, both with the whole file:
//   1. preview: the server checks every row and saves nothing;
//   2. import:  the server checks everything AGAIN, then saves all rows or none.
// The server checks again because anything the browser sends can be changed.
// The same component replaces an old upload (owner, Past uploads): then step 2 is a PUT.

type Preview = {
  rows: number;
  skipped_zero: number;
  period_start: string | null;
  period_end: string | null;
  total_quantity: number;
  errors: { row: number; message: string }[];
  unknown: { name: string; rows: number; suggestions: { id: number; name: string }[] }[];
  overlaps: { id: number; filename: string; period_start: string; period_end: string }[];
  items: { menu_item_id: number; name: string; quantity: number }[];
};
type Upload = { id: number; filename: string; period_start: string; period_end: string; sale_rows: number };
type Dish = { id: number; name: string };

// Same limit as UPLOAD_MAX_BYTES on the server. Checked here first only to give
// a clear message without sending 2 MB for nothing; the server still checks.
const MAX_FILE_BYTES = 2 * 1024 * 1024;
const SHOWN_ERRORS = 50; // the server sends at most this many

export function SalesUpload({ dishes, replacing, onDone }: { dishes: Dish[]; replacing?: Upload; onDone?: () => void }) {
  const router = useRouter();
  const [file, setFile] = useState<{ name: string; csv: string } | null>(null);
  const [matches, setMatches] = useState<Record<string, number>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [imported, setImported] = useState<Upload | null>(null);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [dragging, setDragging] = useState(false);

  function startAgain() {
    setFile(null);
    setMatches({});
    setPreview(null);
    setImported(null);
    setError("");
  }

  async function check(next: { name: string; csv: string }, chosen: Record<string, number>) {
    setPending(true);
    setError("");
    const result = await sendJson<{ ok: boolean; preview: Preview }>("POST", "/api/uploads/preview", {
      filename: next.name,
      csv: next.csv,
      matches: chosen,
    });
    setPending(false);
    if (!result.ok) {
      setPreview(null);
      return setError(result.status === 413 ? "The file is too large. Split it into smaller files." : messageOf(result.error, result.fields));
    }
    setPreview(result.data.preview);
  }

  async function choose(picked: File | undefined) {
    if (!picked) return;
    startAgain();
    if (picked.size > MAX_FILE_BYTES) return setError("The file is larger than 2 MB. Split it into smaller files.");
    const next = { name: picked.name, csv: await picked.text() };
    setFile(next);
    await check(next, {});
  }

  async function match(name: string, value: string) {
    if (!file) return;
    const chosen = { ...matches };
    if (value === "") delete chosen[name];
    else chosen[name] = Number(value);
    setMatches(chosen);
    await check(file, chosen); // the preview shows the totals with this choice
  }

  async function save() {
    if (!file) return;
    setPending(true);
    setError("");
    const body = { filename: file.name, csv: file.csv, matches };
    const result = replacing
      ? await sendJson<{ upload: Upload }>("PUT", `/api/uploads/${replacing.id}`, body)
      : await sendJson<{ upload: Upload }>("POST", "/api/uploads", body);
    setPending(false);
    if (!result.ok) {
      // 400: the file changed its answer (for example, a dish was switched off). The
      // server sends its new preview, so the screen shows what to fix now.
      if (result.status === 400 && isPreview(result.details)) setPreview(result.details);
      // 409: the menu changed between preview and import; check the file again.
      else if (result.status === 409) await check(file, matches);
      return setError(result.status === 413 ? "The file is too large. Split it into smaller files." : messageOf(result.error, result.fields));
    }
    setImported(result.data.upload);
    router.refresh(); // the checklist above (and Past uploads) read the new state
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    void choose(event.dataTransfer.files[0]);
  }

  if (imported) {
    return (
      <Card className="gap-3 px-5 py-5" role="status">
        <h2 className="text-lg font-semibold">{replacing ? "Upload replaced" : "Sales imported"}</h2>
        <p>
          {imported.sale_rows} sales rows from {imported.filename}, {dateRange(imported.period_start, imported.period_end)}.
        </p>
        <div className="flex flex-wrap gap-3">
          {replacing ? (
            <Button onClick={onDone} className="h-11">
              Close
            </Button>
          ) : (
            <>
              <Link href="/closing/count" className="inline-flex h-11 items-center rounded-lg bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90">
                Next: count stock
              </Link>
              <Button variant="outline" onClick={startAgain} className="h-11">
                Upload another file
              </Button>
            </>
          )}
        </div>
      </Card>
    );
  }

  const overlaps = preview?.overlaps.filter((o) => o.id !== replacing?.id) ?? []; // replacing a file overlaps itself
  const unknownNames = new Set(preview?.unknown.map((u) => u.name) ?? []);

  return (
    <div className="flex flex-col gap-5">
      <label
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={
          "flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-6 py-8 text-center " +
          (dragging ? "border-primary bg-primary/5" : "border-input bg-card hover:border-primary/60")
        }
      >
        <span className="font-semibold">{file ? file.name : "Drop the sales CSV here, or click to choose it"}</span>
        <span className="text-sm text-muted-foreground">
          Columns: date, item_name, quantity, and price if you have it. Dates like 2026-11-29. At most 5000 rows and 2 MB.
        </span>
        <input
          type="file"
          accept=".csv,text/csv"
          className="sr-only"
          onChange={(e) => {
            void choose(e.target.files?.[0]);
            e.target.value = ""; // choosing the same file again (after fixing it) still counts as a change
          }}
        />
      </label>
      {!replacing && (
        // A plain link to the route: the browser sends the login cookie and saves the file.
        // Outside the <label>, so clicking it never opens the file chooser.
        <p className="-mt-2 text-sm text-muted-foreground">
          No file at hand?{" "}
          <a href="/api/uploads/sample" download className="font-medium text-primary underline-offset-4 hover:underline">
            Download a sample file for today
          </a>
          , made from the sales of the same weekday last week.
        </p>
      )}

      {pending && <p className="text-muted-foreground" role="status">Checking…</p>}
      {error && (
        <p className="rounded-lg bg-destructive/5 px-4 py-2.5 text-destructive" role="alert">
          {error}
        </p>
      )}

      {preview && file && (
        <>
          <Card className="gap-2 px-5 py-5">
            <h2 className="text-lg font-semibold">Preview: nothing is saved yet</h2>
            <p>
              {preview.rows} sales {preview.rows === 1 ? "row" : "rows"}
              {preview.period_start && preview.period_end && `, ${dateRange(preview.period_start, preview.period_end)}`},{" "}
              {preview.total_quantity} items sold.
            </p>
            {preview.skipped_zero > 0 && (
              <p className="text-sm text-muted-foreground">
                {preview.skipped_zero} {preview.skipped_zero === 1 ? "row has" : "rows have"} quantity 0 and will be skipped.
              </p>
            )}
          </Card>

          {preview.errors.length > 0 && (
            <Card className="gap-3 border-destructive/40 px-5 py-5">
              <h2 className="text-lg font-semibold text-destructive">The file has problems</h2>
              <p>Fix these in the file, save it, then choose it again. Nothing can be imported until they are fixed.</p>
              <ul className="flex flex-col gap-1 text-sm">
                {preview.errors.map((e, k) => (
                  <li key={k}>
                    <span className="font-medium">Row {e.row}:</span> {e.message}
                  </li>
                ))}
              </ul>
              {preview.errors.length >= SHOWN_ERRORS && <p className="text-sm text-muted-foreground">Only the first {SHOWN_ERRORS} problems are shown.</p>}
            </Card>
          )}

          {(preview.unknown.length > 0 || Object.keys(matches).length > 0) && (
            <Card className="gap-4 px-5 py-5">
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-semibold">Names the menu does not know</h2>
                <p className="text-muted-foreground">
                  Choose the dish each name means. Only dishes on the menu can be chosen; the owner adds missing ones on the Menu page.
                </p>
              </div>
              <ul className="flex flex-col gap-3">
                {[...unknownNames, ...Object.keys(matches).filter((n) => !unknownNames.has(n))].map((name, k) => {
                  const suggestions = preview.unknown.find((u) => u.name === name)?.suggestions ?? [];
                  const rows = preview.unknown.find((u) => u.name === name)?.rows;
                  return (
                    <li key={name} className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
                      <label htmlFor={`m-${k}`} className="min-w-56 flex-[1_1_14rem]">
                        <span className="font-medium">“{name}”</span>
                        {rows !== undefined && <span className="text-muted-foreground"> in {rows} {rows === 1 ? "row" : "rows"}</span>}
                        {matches[name] !== undefined && <span className="text-primary"> matched</span>}
                      </label>
                      <select
                        id={`m-${k}`}
                        value={matches[name] ?? ""}
                        disabled={pending}
                        onChange={(e) => void match(name, e.target.value)}
                        className="h-11 min-w-64 flex-[1_1_16rem] rounded-lg border border-input bg-card px-2.5"
                      >
                        <option value="">Choose a dish…</option>
                        {suggestions.length > 0 && (
                          <optgroup label="Looks like">
                            {suggestions.map((d) => (
                              <option key={`s${d.id}`} value={d.id}>
                                {d.name}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="All dishes">
                          {dishes.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </optgroup>
                      </select>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}

          {overlaps.length > 0 && (
            <Card className="gap-2 border-warning-border bg-warning-soft px-5 py-5">
              <h2 className="font-semibold text-warning-foreground">Some of these days are already uploaded</h2>
              <ul className="text-warning-foreground">
                {overlaps.map((o) => (
                  <li key={o.id}>
                    {o.filename}: {dateRange(o.period_start, o.period_end)}
                  </li>
                ))}
              </ul>
              <p className="text-sm text-warning-foreground">
                Importing adds these sales again, so they would count twice. If an old file was wrong, the owner can replace it under
                Past uploads.
              </p>
            </Card>
          )}

          {preview.items.length > 0 && (
            <Card className="gap-0 py-0">
              <h2 className="px-5 pt-5 pb-3 text-lg font-semibold">Sold per dish</h2>
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-y text-sm text-muted-foreground">
                    <th scope="col" className="px-5 py-2.5 font-medium">Dish</th>
                    <th scope="col" className="px-5 py-2.5 text-right font-medium">Quantity</th>
                  </tr>
                </thead>
                <tbody>
                  {[...preview.items]
                    .sort((a, b) => a.name.localeCompare(b.name))
                    .map((i) => (
                      <tr key={i.menu_item_id} className="border-b last:border-b-0">
                        <td className="px-5 py-2.5">{i.name}</td>
                        <td className="px-5 py-2.5 text-right tabular-nums">{i.quantity}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </Card>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={save} disabled={pending || preview.errors.length > 0 || preview.unknown.length > 0} className="h-11">
              {replacing ? `Replace ${replacing.filename}` : `Import ${preview.rows} ${preview.rows === 1 ? "row" : "rows"}`}
            </Button>
            {preview.unknown.length > 0 && preview.errors.length === 0 && (
              <span className="text-sm text-muted-foreground">Choose a dish for every name above first.</span>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function dateRange(start: string, end: string) {
  return start === end ? formatShortDate(start) : `${formatShortDate(start)} to ${formatShortDate(end)}`;
}

// A 400 from the body check names the field ("csv: is empty"); say it in words.
function messageOf(error: string, fields: Record<string, string>) {
  if (fields.csv) return `The file ${fields.csv}.`;
  if (fields.filename) return `The file name ${fields.filename}.`;
  return error;
}

function isPreview(value: unknown): value is Preview {
  return !!value && typeof value === "object" && Array.isArray((value as Preview).errors) && Array.isArray((value as Preview).unknown);
}
