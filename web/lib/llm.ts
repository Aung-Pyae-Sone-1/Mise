import type { SummaryFacts } from "@/lib/summary-text";

// The one call to Claude: turn finished facts into a few sentences.
// Plain fetch to the Messages API, the same pattern as lib/ml.ts. The key is
// read on the server only and is never logged or sent to the browser.

const API_URL = "https://api.anthropic.com/v1/messages";
const API_VERSION = "2023-06-01";

export const SUMMARY_MODEL = "claude-haiku-5-5"; // the cheapest and fastest current model
export const MAX_OUTPUT_TOKENS = 400; // 3-5 sentences fit easily; caps the cost of one call
const TIMEOUT_MS = 20_000; // never wait for ever; the template is used instead
const MAX_TEXT_LENGTH = 2000; // anything longer is not the short summary we asked for

// The instruction. The facts follow as JSON in the user message.
export const INSTRUCTION = [
  "You write a short sales summary for the owner of a restaurant.",
  "You get the facts as JSON. Follow these rules:",
  "- Use only these facts. Do not add other facts, reasons or advice.",
  "- Copy every number exactly as it is written in the JSON, with its ฿ or % sign. Never calculate, round or estimate a number.",
  "- Write 3 to 5 plain sentences in English. No lists, headings or markdown.",
  '- If "compared_with" is null, say that there is no comparison and why, using "no_comparison_because".',
].join("\n");

export type ClaudeAnswer = { ok: true; text: string; model: string } | { ok: false };

// Asks Claude once, with no retries. Any problem (network, timeout, an error
// status, an answer that was cut off or empty) gives { ok: false }, and the
// caller uses the template.
export async function askClaude(facts: SummaryFacts, apiKey: string): Promise<ClaudeAnswer> {
  let res: Response;
  try {
    res = await fetch(API_URL, {
      method: "POST",
      headers: { "x-api-key": apiKey, "anthropic-version": API_VERSION, "content-type": "application/json" },
      body: JSON.stringify({
        model: SUMMARY_MODEL,
        max_tokens: MAX_OUTPUT_TOKENS,
        // Claude Haiku 5.5 "thinks" before answering unless told not to, and the
        // thinking counts toward max_tokens. With the Week facts it used up the 400
        // tokens before writing any text (stop_reason "max_tokens", 14 Dec 2026).
        // Writing sentences from finished facts needs no thinking: off.
        thinking: { type: "disabled" },
        system: INSTRUCTION,
        messages: [{ role: "user", content: JSON.stringify(facts) }],
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (err) {
    console.error("Claude API not reachable:", err instanceof Error ? err.name : "unknown error");
    return { ok: false };
  }

  if (!res.ok) {
    // The status says enough (401 wrong key, 429 too many requests, 529 overloaded).
    // The body is not logged: it is not needed, and logs should stay small.
    console.error("Claude API answered", res.status);
    return { ok: false };
  }

  let body: { stop_reason?: unknown; content?: unknown };
  try {
    body = await res.json();
  } catch {
    console.error("Claude API answered with something that is not JSON");
    return { ok: false };
  }

  // "end_turn" means Claude finished. "max_tokens" would mean the text was cut off.
  if (body.stop_reason !== "end_turn" || !Array.isArray(body.content)) {
    console.error("Claude API did not finish its answer:", String(body.stop_reason));
    return { ok: false };
  }
  const text = body.content
    .filter((block): block is { type: "text"; text: string } => block?.type === "text" && typeof block.text === "string")
    .map((block) => block.text)
    .join("")
    .trim();
  if (text === "" || text.length > MAX_TEXT_LENGTH) {
    console.error("Claude API answer was empty or too long:", text.length, "characters");
    return { ok: false };
  }
  return { ok: true, text, model: SUMMARY_MODEL };
}
