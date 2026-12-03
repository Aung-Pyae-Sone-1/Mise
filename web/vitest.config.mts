import { defineConfig } from "vitest/config";

// Tests run outside Next.js, so load the env file ourselves.
process.loadEnvFile(".env.local");

export default defineConfig({
  test: { environment: "node" },
  resolve: { tsconfigPaths: true }, // understand "@/lib/..." imports, like Next.js does
});
