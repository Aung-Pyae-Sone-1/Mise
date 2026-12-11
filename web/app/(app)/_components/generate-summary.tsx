"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/api-client";
import type { SummaryKind } from "@/lib/queries/summaries";

// Owner only: ask the server to write the summary of one period. The server
// decides everything (which periods are allowed, Claude or the template); this
// button only sends { kind, start } and then reloads the card.
export function GenerateSummary({ kind, start, label }: { kind: SummaryKind; start: string; label: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");

  async function generate() {
    setPending(true);
    setError("");
    const answer = await sendJson("POST", "/api/summaries", { kind, start });
    setPending(false);
    if (!answer.ok) return setError(answer.error); // 409: the sales changed meanwhile, says "try again"
    router.refresh(); // the server page reads the new summary
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <Button type="button" className="h-11 px-4" disabled={pending} onClick={generate}>
        {pending ? "Writing… (a few seconds)" : label}
      </Button>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
