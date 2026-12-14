import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// One sweep over EVERY API route: who may call what.
// It reads the route files from disk, so a route added later without an entry
// below makes this test fail until someone decides who may use it.

const session = vi.hoisted(() => ({ current: null as null | { user: { id: string } } }));
vi.mock("@/auth", () => ({
  auth: async () => session.current,
  handlers: { GET: async () => new Response(null), POST: async () => new Response(null) },
}));

import { pool } from "../lib/db";
import { PERMISSIONS, type Action } from "../lib/auth/permissions";
import { call } from "./helpers/call";
import { createWorld, type TestUser, type World } from "./helpers/world";

// "public": anyone, even logged out. "anyone logged in": any active user.
// Otherwise the action from lib/auth/permissions.ts (the plan's section 5).
type Rule = "public" | "anyone logged in" | Action;

const RULES: Record<string, Rule> = {
  "GET /api/health": "public",
  "POST /api/ml/wake": "public", // wakes the ML service from the login page; answers 204, nothing else
  "GET /api/auth/[...nextauth]": "public", // Auth.js itself: sign in, sign out, session
  "POST /api/auth/[...nextauth]": "public",
  "GET /api/me": "anyone logged in",

  "GET /api/ingredients": "viewDashboard",
  "POST /api/ingredients": "editInventory",
  "GET /api/ingredients/[id]": "viewDashboard",
  "PATCH /api/ingredients/[id]": "editInventory",
  "GET /api/ingredients/[id]/batches": "viewDashboard",
  "POST /api/ingredients/[id]/batches": "editInventory",
  "DELETE /api/batches/[id]": "editInventory",
  "GET /api/ingredients/[id]/counts": "viewDashboard",
  "POST /api/ingredients/[id]/counts": "editInventory",
  "GET /api/ingredients/[id]/adjustments": "viewDashboard",
  "POST /api/ingredients/[id]/adjustments": "recordDiscard",

  "GET /api/menu-items": "viewDashboard",
  "POST /api/menu-items": "editMenu",
  "GET /api/menu-items/[id]": "viewDashboard",
  "PATCH /api/menu-items/[id]": "editMenu",
  "GET /api/menu-items/[id]/recipe": "viewDashboard",
  "PUT /api/menu-items/[id]/recipe/[ingredientId]": "editMenu",
  "DELETE /api/menu-items/[id]/recipe/[ingredientId]": "editMenu",
  "POST /api/recipes/learn": "editMenu",

  "GET /api/uploads": "viewDashboard",
  "POST /api/uploads": "uploadSales",
  "POST /api/uploads/preview": "uploadSales",
  "GET /api/uploads/sample": "uploadSales", // today's sample file (Phase 7)
  "GET /api/uploads/[id]": "viewDashboard",
  "PUT /api/uploads/[id]": "deleteUpload",
  "DELETE /api/uploads/[id]": "deleteUpload",

  "GET /api/settings/hours": "viewDashboard",
  "PUT /api/settings/hours": "editSettings",
  "GET /api/closing-status": "viewDashboard",
  "GET /api/expiring": "viewDashboard",
  "GET /api/recipe-drift": "viewDashboard",

  "POST /api/summaries": "viewReports", // sales summaries hold baht: owner only
};

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
const API = join(__dirname, "../app/api");

// every "METHOD /api/path" exported by a route.ts file
function discover(): { key: string; file: string; method: string }[] {
  const found: { key: string; file: string; method: string }[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name === "route.ts") {
        const url = "/api/" + relative(API, dir).split("\\").join("/");
        const source = readFileSync(path, "utf8");
        for (const m of METHODS) {
          // export const GET = ..., export const { GET, POST } = ..., or export async function GET
          const exported = `export (const (\\{[^}]*\\b${m}\\b[^}]*\\}|${m}\\b)|(async )?function ${m}\\b)`;
          if (new RegExp(exported).test(source)) {
            found.push({ key: `${m} ${url}`, file: path, method: m });
          }
        }
      }
    }
  };
  walk(API);
  return found.sort((a, b) => a.key.localeCompare(b.key));
}

const routes = discover();
// a route without a rule is reported by the first test below, by name
const tested = routes.filter((r) => RULES[r.key] !== undefined && RULES[r.key] !== "public");
const ownerOnly = (rule: Rule) => rule !== "anyone logged in" && rule !== "public" && !(PERMISSIONS[rule] as readonly string[]).includes("staff");

let w: World;
const as = (user: TestUser | null) => {
  session.current = user ? { user: { id: String(user.id) } } : null;
};

// Ids that do not exist and an empty body: an ALLOWED call then stops at
// "not found" or "invalid input" and changes nothing.
async function hit(file: string, method: string) {
  const mod = await import(file);
  const params = { id: "999999999", ingredientId: "999999999" };
  return call(mod[method], method, params, method === "GET" || method === "DELETE" ? undefined : {});
}

beforeAll(async () => {
  w = await createWorld("sweep");
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("no ML service in this test"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  await w.cleanup();
  await pool.end();
});

describe("the list of routes", () => {
  it("has a rule for every route handler, and no rule for a route that does not exist", () => {
    expect(routes.map((r) => r.key)).toEqual(Object.keys(RULES).sort((a, b) => a.localeCompare(b)));
  });

  it("matches the plan: staff may not touch menu, recipes, upload replace/delete, reports, summaries, settings, team", () => {
    const staffForbidden = routes.filter((r) => ownerOnly(RULES[r.key])).map((r) => r.key);
    expect(staffForbidden).toEqual([
      "DELETE /api/menu-items/[id]/recipe/[ingredientId]",
      "DELETE /api/uploads/[id]",
      "PATCH /api/menu-items/[id]",
      "POST /api/menu-items",
      "POST /api/recipes/learn",
      "POST /api/summaries",
      "PUT /api/menu-items/[id]/recipe/[ingredientId]",
      "PUT /api/settings/hours",
      "PUT /api/uploads/[id]",
    ]);
  });
});

describe.each(tested)("$key", ({ key, file, method }) => {
  const rule = RULES[key];

  it("answers 401 to someone not logged in", async () => {
    as(null);
    expect((await hit(file, method)).status).toBe(401);
  });

  it("answers 401 to a disabled user", async () => {
    await pool.query("UPDATE users SET active = false WHERE id = $1", [w.ownerA.id]);
    as(w.ownerA);
    const status = (await hit(file, method)).status;
    await pool.query("UPDATE users SET active = true WHERE id = $1", [w.ownerA.id]);
    expect(status).toBe(401);
  });

  it(ownerOnly(rule) ? "answers 403 to staff" : "lets staff through", async () => {
    as(w.staffA);
    const status = (await hit(file, method)).status;
    if (ownerOnly(rule)) expect(status).toBe(403);
    else expect([401, 403]).not.toContain(status);
  });

  it("lets the owner through", async () => {
    as(w.ownerA);
    expect([401, 403]).not.toContain((await hit(file, method)).status);
  });
});
