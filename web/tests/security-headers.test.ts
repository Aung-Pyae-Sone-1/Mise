import { describe, expect, it } from "vitest";
import nextConfig from "../next.config";

// Clickjacking protection (docs/security.md): every response tells the browser
// never to show Mise inside a frame on another site.
describe("security headers", () => {
  it("forbid framing on every path", async () => {
    const rules = (await nextConfig.headers?.()) ?? [];
    const everyPath = rules.find((rule) => rule.source === "/:path*");
    expect(everyPath?.headers).toEqual(
      expect.arrayContaining([
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        { key: "X-Frame-Options", value: "DENY" },
      ]),
    );
  });
});
