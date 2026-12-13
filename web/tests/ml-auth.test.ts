import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mlAuthHeaders, resetMlAuthCache } from "@/lib/ml-auth";
import { forecastUse, learnRecipes } from "@/lib/ml";

// The metadata server only exists inside Cloud Run, so it is replaced by a fake fetch.
// These tests never reach Google.

const ML = "https://mise-ml-abc123.a.run.app";
const METADATA =
  "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/identity";

// A fake ID token: header.payload.signature, the payload holding "exp" (seconds).
function fakeToken(expiresInSeconds: number, tag = "t") {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${part({ alg: "RS256" })}.${part({ exp: Math.floor(Date.now() / 1000) + expiresInSeconds, tag })}.sig`;
}

beforeEach(() => {
  resetMlAuthCache();
  delete process.env.K_SERVICE;
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.K_SERVICE;
});

describe("mlAuthHeaders", () => {
  it("sends nothing and asks no one outside Cloud Run (local, Docker Compose)", async () => {
    const fetch = vi.spyOn(globalThis, "fetch");
    expect(await mlAuthHeaders("http://127.0.0.1:8000")).toEqual({});
    expect(fetch).not.toHaveBeenCalled();
  });

  it("on Cloud Run, asks the metadata server for a token for the ML service's address", async () => {
    process.env.K_SERVICE = "mise-web";
    const token = fakeToken(3600);
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(token + "\n"));

    expect(await mlAuthHeaders(ML + "/")).toEqual({ authorization: `Bearer ${token}` });

    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${METADATA}?audience=${encodeURIComponent(ML)}`); // no trailing slash, no path
    expect(init.headers).toEqual({ "Metadata-Flavor": "Google" });
  });

  it("keeps the token while it has more than 5 minutes left, then fetches a new one", async () => {
    process.env.K_SERVICE = "mise-web";
    const first = fakeToken(3600, "first");
    const second = fakeToken(3600, "second");
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(first))
      .mockResolvedValueOnce(new Response(second));

    await mlAuthHeaders(ML);
    expect(await mlAuthHeaders(ML)).toEqual({ authorization: `Bearer ${first}` });
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 56 * 60 * 1000); // 4 minutes left
    expect(await mlAuthHeaders(ML)).toEqual({ authorization: `Bearer ${second}` });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("fetches a new token for a different address", async () => {
    process.env.K_SERVICE = "mise-web";
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(fakeToken(3600)));
    await mlAuthHeaders(ML);
    await mlAuthHeaders("https://other-xyz.a.run.app");
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it("fails when the metadata server says no", async () => {
    process.env.K_SERVICE = "mise-web";
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("nope", { status: 404 }));
    await expect(mlAuthHeaders(ML)).rejects.toThrow("metadata server answered 404");
  });
});

describe("the ML calls with the token", () => {
  const input = { sales: [], recipes: [], horizon_days: 14 };
  const forecastAnswer = { holiday_factor: 1, days: [] };

  beforeEach(() => {
    process.env.ML_SERVICE_URL = ML;
  });

  it("the forecast sends the token on Cloud Run, and none locally", async () => {
    process.env.K_SERVICE = "mise-web";
    const token = fakeToken(3600);
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(token))
      .mockResolvedValueOnce(Response.json(forecastAnswer));
    expect(await forecastUse(input)).toEqual(forecastAnswer);
    const [url, init] = fetch.mock.calls[1] as [URL, RequestInit];
    expect(String(url)).toBe(`${ML}/forecast`);
    expect(init.headers).toEqual({ "content-type": "application/json", authorization: `Bearer ${token}` });

    delete process.env.K_SERVICE;
    fetch.mockClear().mockResolvedValueOnce(Response.json(forecastAnswer));
    await forecastUse(input);
    expect((fetch.mock.calls[0][1] as RequestInit).headers).toEqual({ "content-type": "application/json" });
  });

  it("no token means no forecast (null), and the token is never written to the log", async () => {
    process.env.K_SERVICE = "mise-web";
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("", { status: 500 }));
    expect(await forecastUse(input)).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1); // the ML service is not called without a token
    expect(log).toHaveBeenCalledWith("Forecast service not reachable:", "Error: metadata server answered 500");
  });

  it("recipe learning sends the token, and answers 503 when there is none", async () => {
    process.env.K_SERVICE = "mise-web";
    const token = fakeToken(3600);
    const fetch = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(token))
      .mockResolvedValueOnce(Response.json({ recipes: [], fits: [] }));
    await learnRecipes([], []);
    expect((fetch.mock.calls[1][1] as RequestInit).headers).toEqual({
      "content-type": "application/json", authorization: `Bearer ${token}`,
    });

    resetMlAuthCache();
    vi.spyOn(console, "error").mockImplementation(() => {});
    fetch.mockReset().mockResolvedValue(new Response("", { status: 500 }));
    await expect(learnRecipes([], [])).rejects.toMatchObject({ status: 503 });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
