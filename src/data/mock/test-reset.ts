/**
 * Whether the end-to-end reset of the demo data is allowed (pure, so it can be unit tested). Every condition must
 * hold: not production, the mock adapter, an in-memory database (nothing on disk is ever reset), and the explicit
 * E2E_TEST_RESET=1 flag that only playwright.config.ts sets.
 */
export function isTestResetAllowed(
  env: { nodeEnv: string; dataAdapter: string; mockDbPersistence: string },
  flag: string | undefined,
): boolean {
  return env.nodeEnv !== "production" && env.dataAdapter === "mock" && env.mockDbPersistence === "memory" && flag === "1";
}
