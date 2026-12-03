import { HttpError } from "@/lib/auth/authorize";
import type { Learned, SalesRow, UsageRow } from "@/lib/learning";

// The FastAPI service from phase 2. It never sees the database: we send it rows
// as JSON and get results back.

export type LearnResult = {
  recipes: Learned[];
  fits: { ingredient_id: number; days_used: number; rmse: number }[];
};

export async function learnRecipes(usage: UsageRow[], sales: SalesRow[]): Promise<LearnResult> {
  const base = process.env.ML_SERVICE_URL;
  if (!base) throw new Error("ML_SERVICE_URL is not set (see web/.env.local)");

  let res: Response;
  try {
    res = await fetch(new URL("/learn-recipes", base), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ usage, sales }),
      signal: AbortSignal.timeout(60_000), // never wait for ever
    });
  } catch (err) {
    console.error("ML service not reachable:", err);
    throw new HttpError(503, "The recipe learning service is not reachable. Is it running?");
  }

  if (res.status === 422) {
    // the service refused the data and said why (too few days, gaps, ...)
    const body = await res.json().catch(() => ({}));
    throw new HttpError(422, "Recipe learning refused the data", { reason: body.detail ?? "unknown" });
  }
  if (!res.ok) {
    console.error("ML service answered", res.status, await res.text().catch(() => ""));
    throw new HttpError(502, "The recipe learning service failed");
  }
  return (await res.json()) as LearnResult;
}
