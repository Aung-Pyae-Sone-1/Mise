import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../app/api/ml/wake/route";
import { resetMlAuthCache } from "../lib/ml-auth";
import { WAKE_TIMEOUT_MS } from "../lib/ml";

// The wake-up route: it calls the ML service's /health and always answers 204.
// The ML service and Google's metadata server are replaced by a fake fetch.

const ML = "https://mise-ml-abc123.a.run.app";
const METADATA_START = "http://metadata.google.internal/";

beforeEach(() => {
  resetMlAuthCache();
  process.env.ML_SERVICE_URL = ML;
  delete process.env.K_SERVICE;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.K_SERVICE;
});

describe("POST /api/ml/wake", () => {
  it("calls the ML service's /health once and answers 204 with no body", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ status: "ok" }));
    const res = await POST();
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(`${ML}/health`);
    expect(init.headers).toEqual({}); // locally: no token
    expect(init.signal).toBeInstanceOf(AbortSignal); // never waits for ever
    expect(WAKE_TIMEOUT_MS).toBe(20_000); // longer than the measured 13.9 s cold start
  });

  it("on Cloud Run, sends the Google ID token (the ML service is private)", async () => {
    process.env.K_SERVICE = "mise-web";
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      String(input).startsWith(METADATA_START) ? new Response("header.e30.sig") : Response.json({ status: "ok" }));
    expect((await POST()).status).toBe(204);
    const [url, init] = fetch.mock.calls[1] as [URL, RequestInit];
    expect(String(url)).toBe(`${ML}/health`);
    expect(init.headers).toEqual({ authorization: "Bearer header.e30.sig" });
  });

  it("waits for the ML service before answering (Cloud Run gives CPU only during a request)", async () => {
    let wake!: () => void;
    vi.spyOn(globalThis, "fetch").mockReturnValue(
      new Promise((resolve) => (wake = () => resolve(Response.json({ status: "ok" })))));
    let answered = false;
    const pending = POST().then((res) => ((answered = true), res));
    await new Promise((r) => setTimeout(r, 20));
    expect(answered).toBe(false); // still waiting for /health
    wake();
    expect((await pending).status).toBe(204);
  });

  it("still answers 204 when the service is down, refuses, or the token cannot be had", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("connect ECONNREFUSED"));
    expect((await POST()).status).toBe(204);

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("no", { status: 403 }));
    expect((await POST()).status).toBe(204);

    process.env.K_SERVICE = "mise-web";
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("", { status: 500 })); // metadata server
    expect((await POST()).status).toBe(204);
    expect(console.error).toHaveBeenCalledTimes(3); // each failure is in the server log
  });

  it("does nothing without ML_SERVICE_URL", async () => {
    delete process.env.ML_SERVICE_URL;
    const fetch = vi.spyOn(globalThis, "fetch");
    expect((await POST()).status).toBe(204);
    expect(fetch).not.toHaveBeenCalled();
  });
});
