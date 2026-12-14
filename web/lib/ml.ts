import { HttpError } from "@/lib/auth/authorize";
import type { Learned, SalesRow, UsageRow } from "@/lib/learning";
import { mlAuthHeaders } from "@/lib/ml-auth";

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
    // On Cloud Run: a Google ID token, since the ML service is private (lib/ml-auth.ts)
    const auth = await mlAuthHeaders(base);
    res = await fetch(new URL("/learn-recipes", base), {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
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

// ---- the forecast ---------------------------------------------------------------

export type ForecastDay = {
  day: string;
  is_holiday: boolean;
  ingredients: { ingredient_id: number; qty: number }[]; // forecast use that day
};
export type ForecastResult = { holiday_factor: number; days: ForecastDay[] };

export type ForecastInput = {
  sales: { menu_item_id: number; day: string; qty: number }[];
  recipes: { ingredient_id: number; menu_item_id: number; qty: number }[];
  horizon_days: number;
};

// The forecast is read by PAGES (inventory, home), so it never throws: a page
// must still load when the service is off. null means "unavailable"; the reason
// goes to the server log only. 5 seconds at most, so a page never hangs.
export async function forecastUse(input: ForecastInput): Promise<ForecastResult | null> {
  const base = process.env.ML_SERVICE_URL;
  if (!base) {
    console.error("ML_SERVICE_URL is not set (see web/.env.local)");
    return null;
  }
  try {
    const auth = await mlAuthHeaders(base); // on Cloud Run: the Google ID token
    const res = await fetch(new URL("/forecast", base), {
      method: "POST",
      headers: { "content-type": "application/json", ...auth },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(5_000),
    });
    if (!res.ok) {
      // 422: the service refused the data and says why (it is our data, so log it)
      console.error("Forecast service answered", res.status, await res.text().catch(() => ""));
      return null;
    }
    return (await res.json()) as ForecastResult;
  } catch (err) {
    // name and message only (e.g. "TimeoutError: ...", or "Error: metadata server answered 500")
    console.error("Forecast service not reachable:", err instanceof Error ? `${err.name}: ${err.message}` : "unknown error");
    return null;
  }
}

// ---- waking the service up ------------------------------------------------------

// After a quiet period Cloud Run stops the ML service; the first call then waits
// about 14 seconds while it starts (measured 14 Dec 2026), longer than the
// forecast's 5 seconds. The login page asks for this wake-up, so the service is
// usually awake by the time the first page with a forecast loads.
export const WAKE_TIMEOUT_MS = 20_000;

// Calls the service's /health and waits for the answer (at most 20 seconds).
// Never throws: waking up is a courtesy, and nothing depends on it.
export async function wakeMl(): Promise<void> {
  const base = process.env.ML_SERVICE_URL;
  if (!base) return;
  try {
    const auth = await mlAuthHeaders(base); // on Cloud Run: the Google ID token
    const res = await fetch(new URL("/health", base), { headers: auth, signal: AbortSignal.timeout(WAKE_TIMEOUT_MS) });
    if (!res.ok) console.error("ML wake-up answered", res.status);
  } catch (err) {
    console.error("ML wake-up failed:", err instanceof Error ? `${err.name}: ${err.message}` : "unknown error");
  }
}
