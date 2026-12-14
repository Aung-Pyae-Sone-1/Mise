import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Writing a sales summary: Claude, the template, the number check, the daily
// limit, the route, and the day summary after an upload. Claude is replaced by
// a stand-in fetch: these tests never call the real API and need no key.

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({ auth: async () => session.current }));

// summaryPeriods stays real, but one test makes it fail once.
vi.mock("@/lib/queries/summaries", async (importOriginal) => {
  const real = await importOriginal<typeof import("../lib/queries/summaries")>();
  return { ...real, summaryPeriods: vi.fn(real.summaryPeriods) };
});

import { pool } from "../lib/db";
import { INSTRUCTION, MAX_OUTPUT_TOKENS, SUMMARY_MODEL } from "../lib/llm";
import { currentBusinessDay } from "../lib/queries/business";
import {
  bookClaudeCall, CLAUDE_CALLS_PER_DAY, clearSummaries, saveSummary, summaryNumbers, summaryPeriods,
} from "../lib/queries/summaries";
import { writeSummary } from "../lib/sales-summary";
import { summaryFacts, templateSummary } from "../lib/summary-text";
import * as summaries from "../app/api/summaries/route";
import * as uploads from "../app/api/uploads/route";
import * as upload from "../app/api/uploads/[id]/route";
import { call } from "./helpers/call";
import { days, dish, sellOn } from "./helpers/sales";
import { createWorld, type TestUser, type World } from "./helpers/world";

const KEY = "test-key-not-real";
const DAY = { kind: "day", start: "2026-03-15", end: "2026-03-15" } as const;
const WEEK = { kind: "week", start: "2026-03-09", end: "2026-03-15" } as const;

// Claude's answers. GOOD copies numbers from the facts; BAD makes one up.
const GOOD = "Sales on Sunday 15 March 2026 were ฿7,200 from 16 servings, -26.5% compared with Sunday 8 March 2026.";
const BAD = "Sales on Sunday 15 March 2026 were about ฿7,000, roughly a quarter less than the Sunday before.";

const claudeSays = (text: string, stop = "end_turn") =>
  vi.fn(async () => Response.json({ type: "message", stop_reason: stop, content: [{ type: "text", text }] }));

let w: World;
let a: number;
let carbonara: number;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};
const saved = async (businessId: number, kind = "day", start = "2026-03-15") =>
  (await pool.query(
    "SELECT source, model, fallback_reason, summary_text, stats_json FROM sales_summaries WHERE business_id = $1 AND kind = $2 AND period_start = $3",
    [businessId, kind, start],
  )).rows[0] ?? null;
// A stand-in Claude that is slow: while it "writes", a late upload adds a sale
// to Sunday 15 March. undoLateUpload() removes it again for the next tests.
const lateUploadThen = (text: string) => vi.fn(async () => {
  await sellOn(a, w.ownerA.id, "2026-03-15", { [carbonara]: 1 });
  return Response.json({ stop_reason: "end_turn", content: [{ type: "text", text }] });
});
const undoLateUpload = () => pool.query(
  "DELETE FROM uploads WHERE id = (SELECT max(id) FROM uploads WHERE business_id = $1 AND period_start = '2026-03-15')", [a]);
const callsToday = async (businessId: number) =>
  Number((await pool.query("SELECT COALESCE(sum(calls), 0) AS n FROM llm_usage WHERE business_id = $1", [businessId])).rows[0].n);

beforeAll(async () => {
  // The same two weeks as in summaries.test.ts: 2-15 March 2026, with
  // Sunday 15 March at 7,200 baht (-26.5% on Sunday 8 March).
  w = await createWorld("sumwrite");
  a = w.ownerA.businessId;
  carbonara = await dish(a, "Carbonara", 400);
  const steak = await dish(a, "Steak", 1000);
  const tiramisu = await dish(a, "Tiramisu", 200);
  for (const day of days("2026-03-02", "2026-03-14")) {
    await sellOn(a, w.ownerA.id, day, { [carbonara]: 10, [steak]: 5, [tiramisu]: 4 });
  }
  await sellOn(a, w.ownerA.id, "2026-03-15", { [carbonara]: 12, [steak]: 2, [tiramisu]: 2 });
});
beforeEach(async () => {
  await pool.query("DELETE FROM sales_summaries WHERE business_id = $1", [a]);
  await pool.query("DELETE FROM llm_usage WHERE business_id = $1", [a]);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubEnv("ANTHROPIC_API_KEY", KEY);
  as(w.ownerA);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await w.cleanup();
  await pool.end();
});

describe("writeSummary", () => {
  it("without a key, writes the template and books no call", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const fetch = vi.spyOn(globalThis, "fetch");
    const r = await writeSummary(a, DAY);
    expect(r.status).toBe("written");
    expect(await saved(a)).toMatchObject({ source: "template", model: null, fallback_reason: "no_api_key" });
    expect((await saved(a)).summary_text).toMatch(/^Sales on Sunday 15 March 2026: ฿7,200 from 16 servings\./);
    expect(fetch).not.toHaveBeenCalled();
    expect(await callsToday(a)).toBe(0);
  });

  it("sends Claude only the facts, with the key in a header, and saves its text", async () => {
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays(GOOD));
    const r = await writeSummary(a, DAY);
    expect(r).toMatchObject({ status: "written", summary: { source: "llm", model: SUMMARY_MODEL, summary_text: GOOD } });

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(init.headers).toMatchObject({ "x-api-key": KEY, "anthropic-version": "2023-06-01" });
    const body = JSON.parse(String(init.body));
    const facts = summaryFacts(await summaryNumbers(a, DAY));
    expect(body).toEqual({
      model: SUMMARY_MODEL,
      max_tokens: MAX_OUTPUT_TOKENS,
      thinking: { type: "disabled" }, // or thinking eats the 400 tokens (see lib/llm.ts)
      system: INSTRUCTION,
      messages: [{ role: "user", content: JSON.stringify(facts) }],
    });
    // What was sent is what is stored, so a summary can always be checked later.
    expect((await saved(a)).stats_json).toEqual(facts);
    expect(await callsToday(a)).toBe(1);
  });

  it("keeps Claude's summary: asking again costs nothing", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays(GOOD));
    await writeSummary(a, DAY);
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays("other text"));
    fetch.mockClear(); // the same stand-in as above: forget the first call
    expect(await writeSummary(a, DAY)).toMatchObject({ status: "kept", summary: { summary_text: GOOD } });
    expect(fetch).not.toHaveBeenCalled();
    expect(await callsToday(a)).toBe(1);
  });

  it("throws away a text with a number that is not in the facts", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays(BAD));
    await writeSummary(a, DAY);
    expect(await saved(a)).toMatchObject({ source: "template", fallback_reason: "number_check" });
    expect((await saved(a)).summary_text).not.toContain("7,000");
    expect(await callsToday(a)).toBe(1); // the call was made, so it counts
  });

  it("uses the template when Claude fails, is cut off or cannot be reached", async () => {
    const answers = [
      vi.fn(async () => new Response("overloaded", { status: 529 })),
      // an error status, even with a body that looks like a finished answer
      vi.fn(async () => Response.json({ stop_reason: "end_turn", content: [{ type: "text", text: GOOD }] }, { status: 500 })),
      claudeSays("Sales on Sunday 15 March 2026 were", "max_tokens"),
      claudeSays("   "),
      vi.fn(async () => { throw new TypeError("fetch failed"); }),
    ];
    for (const answer of answers) {
      await pool.query("DELETE FROM sales_summaries WHERE business_id = $1", [a]);
      vi.spyOn(globalThis, "fetch").mockImplementation(answer);
      await writeSummary(a, DAY);
      expect(await saved(a)).toMatchObject({ source: "template", fallback_reason: "api_error" });
    }
  });

  it("never writes the key to the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(vi.fn(async () => new Response("bad key", { status: 401 })));
    await writeSummary(a, DAY);
    expect(JSON.stringify(log.mock.calls)).not.toContain(KEY);
  });

  it("tries Claude again where only a template exists", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    await writeSummary(a, DAY);
    vi.stubEnv("ANTHROPIC_API_KEY", KEY);
    vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays(GOOD));
    expect(await writeSummary(a, DAY)).toMatchObject({ status: "written", summary: { source: "llm" } });
  });

  it("stops at the daily limit, without calling Claude", async () => {
    await pool.query("INSERT INTO llm_usage (business_id, day, calls) VALUES ($1, business_day($1, now()), $2)",
      [a, CLAUDE_CALLS_PER_DAY]);
    const fetch = vi.spyOn(globalThis, "fetch");
    await writeSummary(a, DAY);
    expect(await saved(a)).toMatchObject({ source: "template", fallback_reason: "daily_limit" });
    expect(fetch).not.toHaveBeenCalled();
    expect(await callsToday(a)).toBe(CLAUDE_CALLS_PER_DAY);
  });

  it("saves nothing when the sales change while Claude is writing", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(lateUploadThen(GOOD));
    try {
      expect(await writeSummary(a, DAY)).toEqual({ status: "sales_changed" });
      expect(await saved(a)).toBeNull();
    } finally {
      await undoLateUpload();
    }
  });
});

describe("saveSummary", () => {
  const template = async () => {
    const facts = summaryFacts(await summaryNumbers(a, DAY));
    return { text: templateSummary(facts), source: "template" as const, model: null, fallbackReason: "api_error" as const, facts };
  };

  it("never lets a later template replace Claude's text", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays(GOOD));
    await writeSummary(a, DAY);
    // Another request that started earlier and fell back to the template saves last:
    const r = await saveSummary(a, DAY, await summaryNumbers(a, DAY), await template());
    expect(r).toMatchObject({ written: false, summary: { source: "llm", summary_text: GOOD } });
    expect(await saved(a)).toMatchObject({ source: "llm", summary_text: GOOD });
  });

  it("waits while an upload is clearing summaries, then sees the new sales and saves nothing", async () => {
    const numbers = await summaryNumbers(a, DAY);
    const summary = await template();
    // An upload in progress: its transaction has added a sale and cleared, but not committed yet.
    const upload = await pool.connect();
    try {
      await upload.query("BEGIN");
      const id = (await upload.query(
        `INSERT INTO uploads (business_id, uploaded_by, filename, period_start, period_end, status)
         VALUES ($1, $2, 'late.csv', '2026-03-15', '2026-03-15', 'imported') RETURNING id`, [a, w.ownerA.id])).rows[0].id;
      await upload.query(
        "INSERT INTO sales (business_id, menu_item_id, upload_id, sold_on, quantity, unit_price) VALUES ($1, $2, $3, '2026-03-15', 1, 400)",
        [a, carbonara, id]);
      await clearSummaries(upload, a, "2026-03-15", "2026-03-15");

      let finished = false;
      const saving = saveSummary(a, DAY, numbers, summary).then((r) => { finished = true; return r; });
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(finished).toBe(false); // it waits for the upload's lock
      await upload.query("COMMIT");
      expect(await saving).toBeNull(); // then it sees the new sale: the text would be out of date
      expect(await saved(a)).toBeNull();
    } finally {
      upload.release();
      await undoLateUpload();
    }
  });
});

describe("bookClaudeCall", () => {
  it("books at most the daily limit, even when many requests come at once", async () => {
    const results = await Promise.all(Array.from({ length: CLAUDE_CALLS_PER_DAY + 3 }, () => bookClaudeCall(a)));
    expect(results.filter(Boolean)).toHaveLength(CLAUDE_CALLS_PER_DAY);
    expect(await callsToday(a)).toBe(CLAUDE_CALLS_PER_DAY);
  });

  it("counts each business on its own", async () => {
    for (let i = 0; i < CLAUDE_CALLS_PER_DAY; i++) await bookClaudeCall(a);
    expect(await bookClaudeCall(a)).toBe(false);
    expect(await bookClaudeCall(w.ownerB.businessId)).toBe(true);
    await pool.query("DELETE FROM llm_usage WHERE business_id = $1", [w.ownerB.businessId]);
  });
});

describe("POST /api/summaries", () => {
  it("writes the summary of a period the owner may pick (201), then keeps Claude's (200)", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays(GOOD));
    const first = await call(summaries.POST, "POST", {}, { kind: "day", start: "2026-03-15" });
    expect(first.status).toBe(201);
    expect(first.json.summary).toMatchObject({
      kind: "day", period_start: "2026-03-15", period_end: "2026-03-15", source: "llm", summary_text: GOOD, fallback_reason: null,
    });
    expect(first.json.summary).not.toHaveProperty("stats_json");
    const again = await call(summaries.POST, "POST", {}, { kind: "day", start: "2026-03-15" });
    expect(again.status).toBe(200);
  });

  it("writes a finished week too", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    const r = await call(summaries.POST, "POST", {}, { kind: WEEK.kind, start: WEEK.start });
    expect(r.status).toBe(201);
    expect(r.json.summary.summary_text).toMatch(/^Sales in the week of Monday 9 March 2026 to Sunday 15 March 2026/);
  });

  it("answers 404 to a period that may not be summarised, or another business's", async () => {
    for (const body of [
      { kind: "day", start: "2026-03-14" }, // not the newest day
      { kind: "week", start: "2026-03-10" }, // not a Monday
      { kind: "month", start: "2026-03-01" }, // March is not over
    ]) {
      expect((await call(summaries.POST, "POST", {}, body)).status).toBe(404);
    }
    as(w.ownerB); // B has no sales: A's newest day is not B's
    expect((await call(summaries.POST, "POST", {}, { kind: "day", start: "2026-03-15" })).status).toBe(404);
  });

  it("refuses a body that is not exactly { kind, start }", async () => {
    for (const body of [{ kind: "year", start: "2026-03-15" }, { kind: "day", start: "15/03/2026" },
      { kind: "day", start: "2026-03-15", business_id: w.ownerB.businessId }]) {
      expect((await call(summaries.POST, "POST", {}, body)).status).toBe(400);
    }
  });

  it("answers 403 to staff, whatever they ask for", async () => {
    as(w.staffA);
    expect((await call(summaries.POST, "POST", {}, { kind: "day", start: "2026-03-15" })).status).toBe(403);
    expect(await saved(a)).toBeNull();
  });

  it("answers 409 when the sales change while it is being written", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(lateUploadThen(GOOD));
    try {
      expect((await call(summaries.POST, "POST", {}, { kind: "day", start: "2026-03-15" })).status).toBe(409);
    } finally {
      await undoLateUpload();
    }
  });
});

describe("the day summary after an upload", () => {
  // The upload routes refuse future dates, so this business sells on real recent days.
  let u: World;
  let biz: number;
  let yesterday: string;
  let before: string;
  beforeAll(async () => {
    u = await createWorld("sumupload");
    biz = u.ownerA.businessId;
    await dish(biz, "Carbonara", 400);
    const today = await currentBusinessDay(biz);
    const d = (n: number) => pool.query("SELECT ($1::date - $2::int)::text AS d", [today, n]).then((r) => r.rows[0].d as string);
    yesterday = await d(1);
    before = await d(3);
  });
  afterAll(() => u.cleanup());
  beforeEach(() => {
    vi.stubEnv("ANTHROPIC_API_KEY", "");
    as(u.staffA);
  });

  const csv = (day: string) => `date,item_name,quantity\n${day},Carbonara,3`;
  const daySummary = async (day: string) => saved(biz, "day", day);

  it("is written when staff upload the newest day (the owner reads it later)", async () => {
    const r = await call(uploads.POST, "POST", {}, { filename: "day.csv", csv: csv(yesterday) });
    expect(r.status).toBe(201);
    expect(r.json).not.toHaveProperty("summary"); // the upload answer is unchanged: staff see no money
    expect(await daySummary(yesterday)).toMatchObject({ source: "template", fallback_reason: "no_api_key" });
  });

  it("is not written for an older day (a backfill), and the newest day's summary stays", async () => {
    vi.stubEnv("ANTHROPIC_API_KEY", KEY);
    const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(claudeSays("never asked"));
    const r = await call(uploads.POST, "POST", {}, { filename: "old.csv", csv: csv(before) });
    expect(fetch).not.toHaveBeenCalled(); // a backfill never costs a Claude call
    expect(r.status).toBe(201);
    expect(await daySummary(before)).toBeNull();
    expect(await daySummary(yesterday)).not.toBeNull(); // compared with 7 days earlier, not with this day
  });

  it("is written again when the owner replaces the newest day's file", async () => {
    const id = (await pool.query("SELECT id FROM uploads WHERE business_id = $1 AND period_start = $2", [biz, yesterday])).rows[0].id;
    as(u.ownerA);
    const r = await call(upload.PUT, "PUT", { id: String(id) }, { filename: "fixed.csv", csv: `date,item_name,quantity\n${yesterday},Carbonara,5` });
    expect(r.status).toBe(200);
    expect((await daySummary(yesterday)).summary_text).toContain("฿2,000 from 5 servings");
  });

  it("never fails the upload when writing the summary fails", async () => {
    vi.mocked(summaryPeriods).mockRejectedValueOnce(new Error("database hiccup"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await pool.query("DELETE FROM sales_summaries WHERE business_id = $1", [biz]);
    const r = await call(uploads.POST, "POST", {}, { filename: "more.csv", csv: csv(yesterday) });
    expect(r.status).toBe(201);
    expect(log).toHaveBeenCalledWith("Writing the day summary failed:", expect.any(Error));
    expect(await daySummary(yesterday)).toBeNull();
  });
});
