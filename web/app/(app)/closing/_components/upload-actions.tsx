"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/api-client";
import { SalesUpload } from "./sales-upload";

type Upload = { id: number; filename: string; period_start: string; period_end: string; sale_rows: number };

// Owner only: replace or delete one past upload. Hiding these from staff is only
// for a clean screen; the API refuses staff with 403 either way.
export function UploadActions({ upload, dishes }: { upload: Upload; dishes: { id: number; name: string }[] }) {
  const router = useRouter();
  const [mode, setMode] = useState<"idle" | "replace" | "delete">("idle");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function remove() {
    setPending(true);
    setError("");
    const result = await sendJson("DELETE", `/api/uploads/${upload.id}`);
    setPending(false);
    if (!result.ok) return setError(result.status === 404 ? "This upload was already deleted. Reload the page." : result.error);
    router.refresh(); // the upload leaves the list
  }

  if (mode === "replace") {
    return (
      <div className="flex flex-col gap-3 border-t pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="font-medium">Replace {upload.filename} with a corrected file</p>
          <Button variant="outline" onClick={() => setMode("idle")} className="h-11">
            Cancel
          </Button>
        </div>
        <SalesUpload dishes={dishes} replacing={upload} onDone={() => setMode("idle")} />
      </div>
    );
  }

  if (mode === "delete") {
    return (
      <div className="flex flex-col gap-3 border-t pt-4" role="alertdialog" aria-label={`Delete ${upload.filename}`}>
        <p>
          Delete <span className="font-medium">{upload.filename}</span> and its {upload.sale_rows} sales rows? This cannot be undone.
        </p>
        {error && <p className="text-sm text-destructive">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <Button variant="destructive" onClick={remove} disabled={pending} className="h-11">
            {pending ? "Deleting…" : "Yes, delete"}
          </Button>
          <Button variant="outline" onClick={() => setMode("idle")} disabled={pending} className="h-11">
            Keep it
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap gap-3">
      <Button variant="outline" onClick={() => setMode("replace")} className="h-11">
        Replace
      </Button>
      <Button variant="outline" onClick={() => setMode("delete")} className="h-11 text-destructive">
        Delete
      </Button>
    </div>
  );
}
