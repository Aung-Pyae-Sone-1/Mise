import { defineConfig } from "vitest/config";

// Tests run outside Next.js, so load the env file ourselves.
process.loadEnvFile(".env.local");
// Tests must never call the real Claude API (it costs money, and the answers
// change). Remove the key, so a test sees "no key" unless it sets a fake one.
delete process.env.ANTHROPIC_API_KEY;

export default defineConfig({
  test: { environment: "node" },
  resolve: { tsconfigPaths: true }, // understand "@/lib/..." imports, like Next.js does
});
