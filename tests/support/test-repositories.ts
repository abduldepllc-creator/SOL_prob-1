import { createMockDatabase } from "@/data/mock/mock-database";
import { createMockRepositories, type SessionStore } from "@/data/mock/mock-repositories";
import { createDemoSeed } from "@/data/mock/seed";
import { hashPassword, verifyPassword } from "@/lib/security/password";
import { createReferenceNumberProtector } from "@/lib/security/reference-number-protector";
import { createSessionToken, verifySessionToken } from "@/lib/security/session-token";

export const TEST_SECRET = "test-session-secret-with-at-least-32-chars";

export function createTestProtector() {
  return createReferenceNumberProtector({
    encryptionKey: Buffer.alloc(32, 7),
    hashKey: Buffer.alloc(32, 9),
  });
}

/** In-memory session store standing in for the HttpOnly cookie. */
export function createMemorySessionStore(): SessionStore & { token?: string } {
  const store: SessionStore & { token?: string } = {
    async get() {
      return store.token;
    },
    async set(token) {
      store.token = token;
    },
    async clear() {
      store.token = undefined;
    },
  };
  return store;
}

/** A fully wired mock data layer backed by memory (no files touched). */
export function createTestContext() {
  const protector = createTestProtector();
  const sessionStore = createMemorySessionStore();
  const db = createMockDatabase({
    persistence: "memory",
    filePath: "unused.json",
    seed: () =>
      createDemoSeed({
        hashPassword,
        protectReferenceNumber: (raw) => protector.protect(raw),
        now: () => new Date("2026-12-01T00:00:00.000Z"),
      }),
  });
  const repos = createMockRepositories({
    db,
    sessionStore,
    session: {
      create: (userId) => createSessionToken(userId, TEST_SECRET),
      verify: (token) => verifySessionToken(token, TEST_SECRET),
      ttlSeconds: 3600,
    },
    passwords: { verify: verifyPassword, dummyHash: hashPassword("dummy") },
  });
  return { db, repos, protector, sessionStore };
}
