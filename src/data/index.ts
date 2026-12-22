import "server-only";

import { getServerEnv } from "@/config/env";
import { createCookieSessionStore } from "@/data/mock/cookie-session-store";
import { createMockDatabase, type MockDatabase } from "@/data/mock/mock-database";
import { createMockRepositories } from "@/data/mock/mock-repositories";
import { createDemoSeed } from "@/data/mock/seed";
import type { Repositories } from "@/data/repositories";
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
          protectReferenceNumber: (raw) => protector.protect(raw),
          now: () => new Date(),
        }),
    });
  }
  return globalThis.__bijliwiseMockDb;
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
      throw new Error(
        "DATA_ADAPTER=supabase is not available yet. The Supabase adapter is delivered in Phase 5; use DATA_ADAPTER=mock.",
      );
  }
}

export function isMockAdapter(): boolean {
  return getServerEnv().dataAdapter === "mock";
}
