import { fileURLToPath } from "node:url";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // `server-only` throws outside the React Server environment; unit tests
      // exercise server modules directly, so it is replaced with a no-op.
      "server-only": fileURLToPath(new URL("./tests/support/server-only-stub.ts", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    restoreMocks: true,
    // Unit tests run on the synthetic tariff data unless a test passes the approved rows explicitly.
    env: { MOCK_TARIFF_DATA: "synthetic" },
  },
});
