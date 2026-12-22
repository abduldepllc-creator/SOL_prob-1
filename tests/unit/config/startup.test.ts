import { afterEach, describe, expect, it, vi } from "vitest";

/**
 * Audit I4: invalid configuration must stop a production server before it
 * serves requests. register() is what Next.js awaits before accepting traffic.
 */
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

function stubProductionWithoutSecrets() {
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("NEXT_RUNTIME", "nodejs");
  vi.stubEnv("NEXT_PHASE", "phase-production-server");
  vi.stubEnv("SESSION_SECRET", "");
  vi.stubEnv("REFERENCE_NUMBER_ENCRYPTION_KEYS", "");
  vi.stubEnv("REFERENCE_NUMBER_HASH_KEYS", "");
}

describe("server startup", () => {
  it("exits the process in production when configuration is invalid", async () => {
    stubProductionWithoutSecrets();
    const exit = vi.spyOn(process, "exit").mockImplementation((() => {
      throw new Error("process.exit called");
    }) as never);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { register } = await import("@/instrumentation");
    await expect(register()).rejects.toThrow("process.exit called");
    expect(exit).toHaveBeenCalledWith(1);
    expect(error.mock.calls.join()).toMatch(/Refusing to start[\s\S]*Missing required secrets/);
  });

  it("does not validate runtime secrets during next build", async () => {
    stubProductionWithoutSecrets();
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    const { register } = await import("@/instrumentation");
    await register();
    expect(exit).not.toHaveBeenCalled();
  });
});
