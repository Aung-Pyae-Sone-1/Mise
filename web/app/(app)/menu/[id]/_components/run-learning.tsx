"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { sendJson } from "@/lib/api-client";

type Result = {
  saved: number;
  learned: number;
  min_share_pct: number;
  skipped_ingredients: { ingredient_id: number; name: string; days: number }[];
  dropped_days: { negative: number; no_sales: number };
};

// Owner only: learn every dish's real recipe from stock counts and sales.
// It runs for the WHOLE menu (each run replaces the last one), not just this dish.
export function RunLearning() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");

  async function run() {
    setPending(true);
    setError("");
    setResult(null);
    const answer = await sendJson<Result>("POST", "/api/recipes/learn");
    setPending(false);
    if (!answer.ok) {
      // 503: the ML service is off. 422: not enough history, or it refused the data.
      const reason = typeof answer.fields.reason === "string" ? ` (${answer.fields.reason})` : "";
      return setError(answer.error + reason);
    }
    setResult(answer.data);
    router.refresh(); // show the new learned amounts
  }

  return (
    <div className="flex max-w-md flex-col items-end gap-2">
      <Button type="button" className="h-11 px-4" disabled={pending} onClick={run}>
        {pending ? "Learning…" : "Run recipe learning"}
      </Button>
      <p className="text-right text-sm text-muted-foreground">Updates every dish, from all stock counts and sales.</p>
      {error && (
        <p role="alert" className="text-right text-sm text-destructive">
          {error}
        </p>
      )}
      {result && (
        <div role="status" className="flex flex-col gap-1 rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <strong>
            Saved {result.saved} learned amounts for the whole menu.
          </strong>
          <span>
            {result.learned - result.saved} tiny values were left out as noise (a dish must explain at least {result.min_share_pct}% of
            an ingredient&apos;s use).
          </span>
          {(result.dropped_days.negative > 0 || result.dropped_days.no_sales > 0) && (
            <span>
              Days left out: {result.dropped_days.negative} with negative use, {result.dropped_days.no_sales} without sales.
            </span>
          )}
          {result.skipped_ingredients.length > 0 && (
            <span>
              Not enough history yet: {result.skipped_ingredients.map((s) => `${s.name} (${s.days} days)`).join(", ")}.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
