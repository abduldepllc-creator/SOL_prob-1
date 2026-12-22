import { createMockDatabase } from "@/data/mock/mock-database";
import { createMockRepositories, type SessionStore } from "@/data/mock/mock-repositories";
import { createDemoSeed } from "@/data/mock/seed";
import { hashPassword, verifyPassword } from "@/lib/security/password";
import { createReferenceNumberProtector } from "@/lib/security/reference-number-protector";
import { createSessionToken, verifySessionToken } from "@/lib/security/session-token";

export const TEST_SECRET = "test-session-secret-with-at-least-32-chars";

/** Fixed, test-only keys (32 distinct bytes each). Never used outside unit tests. */
export const TEST_ENCRYPTION_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 7 + 3) % 256));
export const TEST_HASH_KEY = Buffer.from(Array.from({ length: 32 }, (_, i) => (i * 11 + 5) % 256));

export function createTestProtector() {
  return createReferenceNumberProtector({
    encryption: { activeKeyId: "t1", keys: new Map([["t1", TEST_ENCRYPTION_KEY]]) },
    hashing: { activeKeyId: "h1", keys: new Map([["h1", TEST_HASH_KEY]]) },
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
        protectReferenceNumber: (raw, context) => protector.protect(raw, context),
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
    logger: { error: () => undefined },
  });
  return { db, repos, protector, sessionStore };
}
