import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { getRedirectUrl, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { config, proxy } from "../proxy";
import { hasLoginCookie } from "../lib/auth/login-cookie";

// proxy.ts: a visitor without a login cookie gets a real redirect to /login before
// any page is made. These tests check WHERE it runs (the matcher) and WHAT it does.

const runsOn = (url: string) => unstable_doesMiddlewareMatch({ config, url });

describe("where the proxy runs", () => {
  it("runs on every app page", () => {
    for (const url of ["/", "/menu", "/menu/4", "/inventory", "/inventory/12", "/closing", "/closing/count",
      "/closing/uploads", "/settings", "/reports", "/reports/history", "/?summary=week&start=2026-11-30"]) {
      expect(runsOn(url), url).toBe(true);
    }
  });

  it("leaves the public pages, the API, Next.js files and other files alone", () => {
    for (const url of ["/login", "/logged-out", "/about", "/api", "/api/me", "/api/health",
      "/api/auth/session", "/api/uploads/preview", "/_next/static/chunks/main.js", "/_next/image?url=x",
      "/favicon.ico", "/robots.txt"]) {
      expect(runsOn(url), url).toBe(false);
    }
  });

  it("does not skip pages that only START with a public name", () => {
    // "login$" means exactly /login, so a page like /login-help would still be checked
    expect(runsOn("/login-help")).toBe(true);
    expect(runsOn("/apikeys")).toBe(true);
  });
});

function visit(path: string, cookies: Record<string, string> = {}) {
  const req = new NextRequest(`https://mise.example${path}`);
  for (const [name, value] of Object.entries(cookies)) req.cookies.set(name, value);
  return proxy(req);
}

describe("what the proxy does", () => {
  it("sends a visitor with no login cookie to /login with a real 307", () => {
    const res = visit("/inventory");
    expect(res.status).toBe(307);
    expect(getRedirectUrl(res)).toBe("https://mise.example/login");
  });

  it("keeps the address of the site it was asked on (no host is hard-coded)", () => {
    const res = proxy(new NextRequest("http://localhost:3000/menu"));
    expect(getRedirectUrl(res)).toBe("http://localhost:3000/login");
  });

  it("lets a visitor with a login cookie through to the page, which checks it properly", () => {
    for (const name of ["authjs.session-token", "__Secure-authjs.session-token", "__Secure-authjs.session-token.0"]) {
      const res = visit("/inventory", { [name]: "anything" });
      expect(getRedirectUrl(res), name).toBeNull();
      expect(res.headers.get("x-middleware-next"), name).toBe("1"); // NextResponse.next()
    }
  });

  it("is not fooled by other cookies", () => {
    const res = visit("/", { mise_theme: "dark", mise_units: "kg", "authjs.csrf-token": "x" });
    expect(getRedirectUrl(res)).toBe("https://mise.example/login");
  });
});

describe("hasLoginCookie", () => {
  it("knows Auth.js's login cookie names, and only those", () => {
    expect(hasLoginCookie(["authjs.session-token"])).toBe(true);
    expect(hasLoginCookie(["x", "__Secure-authjs.session-token.1"])).toBe(true);
    expect(hasLoginCookie([])).toBe(false);
    expect(hasLoginCookie(["authjs.session-token-old", "my-authjs.session-token", "authjs.callback-url"])).toBe(false);
  });
});
