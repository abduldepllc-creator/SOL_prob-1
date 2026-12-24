import "server-only";

import { getServerEnv } from "@/config/env";
import { createCookieSessionStore } from "@/data/mock/cookie-session-store";
import { createMockDatabase, type MockDatabase } from "@/data/mock/mock-database";
import { createMockRepositories } from "@/data/mock/mock-repositories";
import { createDemoSeed } from "@/data/mock/seed";
import { isTestResetAllowed } from "@/data/mock/test-reset";
import type { Repositories } from "@/data/repositories";
import type { FileStorage } from "@/data/storage/file-storage";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import { hashPassword, verifyPassword } from "@/lib/security/password";
import { getReferenceNumberProtector } from "@/lib/security/protector";
import {
  createSessionToken,
  SESSION_TTL_SECONDS,
  verifySessionToken,
} from "@/lib/security/session-token";

/**
 * Composition root for the data layer. Services call getRepositories() and
 * never know which adapter is active. Switching to Supabase in Phase 5 means
 * adding a `case "supabase"` here — no service or UI changes.
 */

declare global {
  // Survives Next.js dev hot reloads so the mock database is loaded once.
  var __bijliwiseMockDb: MockDatabase | undefined;
  var __bijliwiseMockFiles: FileStorage | undefined;
}

let repositories: Repositories | null = null;

function getMockDatabase(): MockDatabase {
  if (!globalThis.__bijliwiseMockDb) {
    const env = getServerEnv();
    const protector = getReferenceNumberProtector();
    globalThis.__bijliwiseMockDb = createMockDatabase({
      persistence: env.mockDbPersistence,
      filePath: env.mockDbPath,
      seed: () =>
        createDemoSeed({
          hashPassword,
          protectReferenceNumber: (raw, context) => protector.protect(raw, context),
          now: () => new Date(),
        }),
    });
  }
  return globalThis.__bijliwiseMockDb;
}

/**
 * Private storage for uploaded files. The mock adapter uses the gitignored
 * MOCK_UPLOADS_DIR (memory when MOCK_DB_PERSISTENCE=memory, so files and
 * records are lost together); Phase 5 uses a private Supabase Storage bucket.
 */
export function getFileStorage(): FileStorage {
  const env = getServerEnv();
  switch (env.dataAdapter) {
    case "mock":
      globalThis.__bijliwiseMockFiles ??= createMockFileStorage({ mode: env.mockDbPersistence, root: env.mockUploadsDir });
      return globalThis.__bijliwiseMockFiles;
    case "supabase":
      throw new Error("DATA_ADAPTER=supabase is not available until Phase 5.");
  }
}

/** "memory" when the mock database will lose all data on restart (shown in the app). */
export function getPersistenceMode(): "file" | "memory" | "database" {
  const env = getServerEnv();
  return env.dataAdapter === "mock" ? env.mockDbPersistence : "database";
}

export function getRepositories(): Repositories {
  if (repositories) return repositories;
  const env = getServerEnv();

  switch (env.dataAdapter) {
    case "mock":
      repositories = createMockRepositories({
        db: getMockDatabase(),
        sessionStore: createCookieSessionStore(env.nodeEnv === "production"),
        session: {
          create: (userId) => createSessionToken(userId, env.sessionSecret),
          verify: (token) => verifySessionToken(token, env.sessionSecret),
          ttlSeconds: SESSION_TTL_SECONDS,
        },
        passwords: { verify: verifyPassword, dummyHash: hashPassword("timing-equalizer") },
      });
      return repositories;
    case "supabase":
      // Unreachable: getServerEnv() refuses this value until Phase 5.
      throw new Error("DATA_ADAPTER=supabase is not available until Phase 5.");
  }
}

/** Prepares the active adapter at startup (loads or seeds the mock database). */
export async function initializeDataLayer(): Promise<void> {
  if (getServerEnv().dataAdapter === "mock") await getMockDatabase().read(() => null);
}

/**
 * End-to-end tests only: puts the in-memory demo data back to the fresh seed. Allowed only when every one of these
 * holds: the mock adapter, MOCK_DB_PERSISTENCE=memory, E2E_TEST_RESET=1 (set by playwright.config.ts) and not
 * production. Returns false (and changes nothing) otherwise.
 */
export async function resetMockDataForTests(): Promise<boolean> {
  const env = getServerEnv();
  if (!isTestResetAllowed(env, process.env.E2E_TEST_RESET)) return false;
  await getMockDatabase().resetToSeed();
  return true;
}

export function isMockAdapter(): boolean {
  return getServerEnv().dataAdapter === "mock";
}
