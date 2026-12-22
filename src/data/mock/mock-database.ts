import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { ConnectionRecord } from "@/domain/connections/types";
import type { Profile } from "@/domain/profiles/types";

/**
 * Local development database for the mock adapter.
 *
 * - Persists to a gitignored JSON file (default .data/mock-db.json).
 * - Falls back to in-memory storage when the file system is unavailable
 *   (read-only deployments, permissions), logging a warning once.
 * - All operations run through a single queue, so concurrent server actions
 *   cannot interleave read-modify-write cycles.
 * - Transactions work on a deep copy and only commit if the callback
 *   succeeds; callers always receive copies, never live references.
 *
 * This is NOT the production database and has no relationship to browser
 * storage. Phase 5 swaps it for Supabase behind the same repository
 * interfaces.
 */

export const MOCK_SCHEMA_VERSION = 1;

/** Mock-only user record (Supabase Auth owns this table in production). */
export interface MockUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface MockDatabaseState {
  schemaVersion: number;
  /** Marks the file as development data so it is never mistaken for real records. */
  notice: string;
  seededAt: string;
  users: MockUserRecord[];
  profiles: Profile[];
  connections: ConnectionRecord[];
}

export interface MockDatabase {
  read<T>(fn: (state: Readonly<MockDatabaseState>) => T): Promise<T>;
  transaction<T>(fn: (draft: MockDatabaseState) => T): Promise<T>;
  /** Current persistence mode (may degrade from "file" to "memory"). */
  readonly mode: "file" | "memory";
}

export interface MockDatabaseOptions {
  persistence: "file" | "memory";
  filePath: string;
  seed: () => MockDatabaseState;
  logger?: Pick<Console, "warn">;
}

export const MOCK_DATA_NOTICE =
  "BijliWise local development data. Contains demonstration records only. Do not commit.";

function isMockState(value: unknown): value is MockDatabaseState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<MockDatabaseState>;
  return (
    v.schemaVersion === MOCK_SCHEMA_VERSION &&
    Array.isArray(v.users) &&
    Array.isArray(v.profiles) &&
    Array.isArray(v.connections)
  );
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

export function createMockDatabase(options: MockDatabaseOptions): MockDatabase {
  const logger = options.logger ?? console;
  const filePath = resolve(options.filePath);
  let mode: "file" | "memory" = options.persistence;
  let state: MockDatabaseState | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  function degradeToMemory(reason: string, error?: unknown) {
    if (mode === "memory") return;
    mode = "memory";
    logger.warn(
      `[bijliwise] Mock database: ${reason}. Falling back to in-memory storage (data resets on restart).`,
      error instanceof Error ? error.message : "",
    );
  }

  async function persist(next: MockDatabaseState): Promise<void> {
    if (mode !== "file") return;
    const json = `${JSON.stringify(next, null, 2)}\n`;
    const tempPath = `${filePath}.${process.pid}.tmp`;
    try {
      await mkdir(dirname(filePath), { recursive: true });
      await writeFile(tempPath, json, "utf8");
      try {
        await rename(tempPath, filePath);
      } catch (error) {
        // Windows may refuse to replace a file another process has open.
        if (errorCode(error) !== "EPERM" && errorCode(error) !== "EBUSY") throw error;
        await writeFile(filePath, json, "utf8");
      }
    } catch (error) {
      degradeToMemory(`could not write ${filePath}`, error);
    }
  }

  async function load(): Promise<MockDatabaseState> {
    if (state) return state;

    if (mode === "file") {
      try {
        const parsed: unknown = JSON.parse(await readFile(filePath, "utf8"));
        if (isMockState(parsed)) {
          state = parsed;
          return state;
        }
        const backup = `${filePath}.incompatible-${Date.now()}`;
        await rename(filePath, backup);
        logger.warn(`[bijliwise] Mock database schema changed; previous file moved to ${backup}. Re-seeding demo data.`);
      } catch (error) {
        if (errorCode(error) !== "ENOENT") {
          if (error instanceof SyntaxError) {
            const backup = `${filePath}.corrupt-${Date.now()}`;
            await rename(filePath, backup).catch(() => undefined);
            logger.warn(`[bijliwise] Mock database file was not valid JSON; moved to ${backup}. Re-seeding demo data.`);
          } else {
            degradeToMemory(`could not read ${filePath}`, error);
          }
        }
      }
    }

    const seeded = options.seed();
    await persist(seeded);
    state = seeded;
    return state;
  }

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = queue.then(operation, operation);
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    get mode() {
      return mode;
    },
    read(fn) {
      return enqueue(async () => structuredClone(fn(await load())));
    },
    transaction(fn) {
      return enqueue(async () => {
        const draft = structuredClone(await load());
        const result = fn(draft);
        await persist(draft);
        state = draft;
        return structuredClone(result);
      });
    },
  };
}
