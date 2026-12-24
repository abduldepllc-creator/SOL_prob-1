import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.E2E_PORT ?? 3100);

/**
 * End-to-end tests run against the dev server with the mock adapter in
 * memory-only mode, so every run starts from the same demo seed and never
 * touches the developer's .data/mock-db.json. Each test also starts from fresh
 * demo data (tests/e2e/fixtures.ts), so test order does not matter.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  // The dev server compiles routes on first visit, which can exceed the 5s default.
  expect: { timeout: 20_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop-chromium", use: { ...devices["Desktop Chrome"] }, testIgnore: /responsive\.spec\.ts/ },
    // Phone layout: the responsive checks, the Phase 2 flows (bills, readings, timeline), the Phase 3 estimate screens
    // the Phase 4A bill investigator and the Phase 4B simulator.
    { name: "mobile-chromium", use: { ...devices["Pixel 7"] }, testMatch: /(responsive|bills|readings|estimates|forecast-budget|investigator|simulator|alerts)\.spec\.ts/ },
  ],
  webServer: {
    command: `npx next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      DATA_ADAPTER: "mock",
      MOCK_DB_PERSISTENCE: "memory",
      // Lets tests/e2e/fixtures.ts reset the demo data before each test (in-memory mock data only).
      E2E_TEST_RESET: "1",
      NEXT_TELEMETRY_DISABLED: "1",
    },
  },
});
