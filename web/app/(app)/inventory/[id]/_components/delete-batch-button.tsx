"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/api-client";

// Undo a delivery entered by mistake today. Two clicks (Delete, then Yes), so a
// slip of the mouse cannot delete it. The server refuses once any is used.
export function DeleteBatchButton({ batchId }: { batchId: number }) {
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  async function remove() {
    setPending(true);
    const result = await sendJson("DELETE", `/api/batches/${batchId}`);
    setPending(false);
    if (!result.ok) return setError(result.error);
    router.refresh();
  }

  if (error) return <span className="text-sm text-destructive">{error}</span>;
  if (!asking) {
    return (
      <Button type="button" variant="ghost" className="h-11 text-destructive" onClick={() => setAsking(true)}>
        Delete
      </Button>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap">
      <span className="text-sm">Delete this delivery?</span>
      <Button type="button" variant="destructive" className="h-11" disabled={pending} onClick={remove}>
        Yes
      </Button>
      <Button type="button" variant="ghost" className="h-11" onClick={() => setAsking(false)}>
        No
      </Button>
    </span>
  );
}
