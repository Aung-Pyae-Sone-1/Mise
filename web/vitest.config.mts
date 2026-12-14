import { existsSync } from "node:fs";
import { configDefaults, defineConfig } from "vitest/config";

// Tests run outside Next.js, so load the env file ourselves. CI has no
// .env.local: there DATABASE_URL comes from the job's settings instead.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
// Tests must never call the real Claude API (it costs money, and the answers
// change). Remove the key, so a test sees "no key" unless it sets a fake one.
delete process.env.ANTHROPIC_API_KEY;

// The contract test needs the real ML service (tests/ml-contract.test.ts). It
// only exists for Vitest when ML_CONTRACT_URL is set, so a plain `npm test`
// leaves it out, and the CI job that sets it can never pass by skipping it.
const contract = process.env.ML_CONTRACT_URL ? [] : ["tests/ml-contract.test.ts"];

export default defineConfig({
  test: { environment: "node", exclude: [...configDefaults.exclude, ...contract] },
  resolve: { tsconfigPaths: true }, // understand "@/lib/..." imports, like Next.js does
});
