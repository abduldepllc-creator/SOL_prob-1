import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

/**
 * Checks against the REAL development Supabase database (Phase 5A).
 * Run on purpose with `npm run db:check-remote`. Never part of `npm test` or CI.
 */
export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "server-only": fileURLToPath(new URL("./tests/support/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/remote/**/*.test.ts"],
    // One connection, one transaction: run the checks in order, one file at a time.
    fileParallelism: false,
    sequence: { concurrent: false },
    testTimeout: 120_000,
    hookTimeout: 120_000,
    pool: "vmThreads",
  },
});
