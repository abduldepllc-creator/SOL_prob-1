import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, stat, unlink } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import type { AlertDismissalRecord } from "@/domain/alerts/types";
import type { OcrExtractionRecord } from "@/domain/bills/extraction";
import type { BillRecord } from "@/domain/bills/types";
import type { NextReadingDateRecord } from "@/data/repositories/next-reading-repository";
import type { UnitBudgetRecord } from "@/domain/budget/types";
import type { ConnectionRecord, MeterRecord } from "@/domain/connections/types";
import type { DocumentRecord } from "@/domain/files/types";
import type { Profile } from "@/domain/profiles/types";
import type { MeterReadingRecord, MeterSettingCorrectionRecord } from "@/domain/readings/types";

/**
 * Local development database for the mock adapter.
 *
 * SINGLE PROCESS ONLY. State is loaded once and cached in this process; there
 * is no cross-process locking. Never run two servers against the same file,
 * and never use the mock adapter on Vercel or any serverless host (read-only
 * or per-instance file systems, separate memory per instance, data lost on
 * cold start). If the file changes underneath a running server, the next
 * write fails loudly instead of overwriting the other change.
 *
 * Persistence is chosen once, at startup:
 *   - "file":   a gitignored JSON file (default .data/mock-db.json)
 *   - "memory": nothing is written; a warning is logged when the database is
 *               created. A file database never silently degrades to memory.
 *
 * Guarantees:
 *   - All operations run through one queue, so read-modify-write cycles
 *     cannot interleave inside the process.
 *   - A transaction works on a deep copy. It becomes visible only after it was
 *     durably written (temp file + fsync + atomic rename). If the write fails,
 *     the transaction rejects with MockDatabaseError and nothing changes.
 *   - A missing file is seeded with demo data. A corrupt, unreadable or
 *     outdated file is NEVER overwritten: loading fails with instructions to
 *     run `npm run mock:reset`.
 *
 * This is NOT the production database and has no relationship to browser
 * storage. Phase 5 swaps it for Supabase behind the same repository interfaces.
 */

/**
 * Bump whenever the stored shape changes. An older file is refused (never
 * migrated or overwritten); run `npm run mock:reset`.
 *   2 — Phase 1 corrections (meters)
 *   3 — Phase 2 (readings, bills, documents, OCR metadata, setting corrections)
 *   4 — Phase 3 (connection residential status / prepaid / net metering, bill MDI)
 *   5 — Phase 3 (unit budgets)
 *   6 — Phase 3 (saved next reading dates)
 *   7 — Phase 4C (alert dismissals)
 */
export const MOCK_SCHEMA_VERSION = 7;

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
  meters: MeterRecord[];
  readings: MeterReadingRecord[];
  meterSettingCorrections: MeterSettingCorrectionRecord[];
  bills: BillRecord[];
  documents: DocumentRecord[];
  ocrExtractions: OcrExtractionRecord[];
  unitBudgets: UnitBudgetRecord[];
  nextReadingDates: NextReadingDateRecord[];
  alertDismissals: AlertDismissalRecord[];
}

export interface MockDatabase {
  read<T>(fn: (state: Readonly<MockDatabaseState>) => T): Promise<T>;
  transaction<T>(fn: (draft: MockDatabaseState) => T): Promise<T>;
  /** Persistence mode, fixed when the database is created. */
  readonly mode: "file" | "memory";
  /**
   * Memory mode only: replaces every record with a fresh demo seed (used by the end-to-end tests so each test starts
   * from the same data). Refused in file mode, where `npm run mock:reset` is the way to start again.
   */
  resetToSeed(): Promise<void>;
}

export interface MockDatabaseFileSystem {
  rename: typeof rename;
}

export interface MockDatabaseOptions {
  persistence: "file" | "memory";
  filePath: string;
  seed: () => MockDatabaseState;
  logger?: Pick<Console, "warn">;
  /** Test seam for simulating Windows rename failures. */
  fileSystem?: MockDatabaseFileSystem;
  /** Delays between rename attempts on EPERM/EBUSY/EACCES (milliseconds). */
  renameRetryDelaysMs?: readonly number[];
}

export const MOCK_DATA_NOTICE =
  "BijliWise local development data. Contains demonstration records only. Do not commit.";

const RESET_HINT = 'Stop the dev server and run "npm run mock:reset" to start again from fresh demo data.';

/** Every failure to load or durably save the mock database. */
export class MockDatabaseError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MockDatabaseError";
  }
}

function isMockState(value: unknown): value is MockDatabaseState {
  if (typeof value !== "object" || value === null) return false;
  const v = value as Partial<MockDatabaseState>;
  return (
    v.schemaVersion === MOCK_SCHEMA_VERSION &&
    Array.isArray(v.users) &&
    Array.isArray(v.profiles) &&
    Array.isArray(v.connections) &&
    Array.isArray(v.meters) &&
    Array.isArray(v.readings) &&
    Array.isArray(v.meterSettingCorrections) &&
    Array.isArray(v.bills) &&
    Array.isArray(v.documents) &&
    Array.isArray(v.ocrExtractions) &&
    Array.isArray(v.unitBudgets) &&
    Array.isArray(v.nextReadingDates) &&
    Array.isArray(v.alertDismissals)
  );
}

function errorCode(error: unknown): string | undefined {
  return typeof error === "object" && error !== null && "code" in error
    ? String((error as { code: unknown }).code)
    : undefined;
}

const RETRYABLE_RENAME_CODES = new Set(["EPERM", "EBUSY", "EACCES"]);
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

interface FileIdentity {
  mtimeMs: number;
  size: number;
}

export function createMockDatabase(options: MockDatabaseOptions): MockDatabase {
  const logger = options.logger ?? console;
  const fs = options.fileSystem ?? { rename };
  const retryDelays = options.renameRetryDelaysMs ?? [25, 50, 100, 200, 400];
  const filePath = resolve(options.filePath);
  const mode = options.persistence;
  let state: MockDatabaseState | null = null;
  /** What the file looked like after our last read/write; used to detect other writers. */
  let known: FileIdentity | null = null;
  let queue: Promise<unknown> = Promise.resolve();

  if (mode === "memory") {
    logger.warn(
      "[bijliwise] Mock database is running IN MEMORY (MOCK_DB_PERSISTENCE=memory): " +
        "every change is lost when the server restarts.",
    );
  }

  async function identity(): Promise<FileIdentity | null> {
    try {
      const s = await stat(filePath);
      return { mtimeMs: s.mtimeMs, size: s.size };
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;
      throw error;
    }
  }

  async function renameWithRetry(from: string, to: string): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await fs.rename(from, to);
        return;
      } catch (error) {
        // Windows briefly refuses to replace a file that an editor, antivirus
        // or indexer has open. Retry, but never fall back to a non-atomic write.
        if (!RETRYABLE_RENAME_CODES.has(errorCode(error) ?? "") || attempt >= retryDelays.length) throw error;
        await sleep(retryDelays[attempt]);
      }
    }
  }

  async function persist(next: MockDatabaseState): Promise<void> {
    if (mode !== "file") return;
    const tempPath = `${filePath}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
    try {
      const current = await identity();
      if (state && (current?.mtimeMs !== known?.mtimeMs || current?.size !== known?.size)) {
        throw new MockDatabaseError(
          `${filePath} was changed or removed outside this server (another process or a reset). ` +
            `The mock database is single-process only; restart the dev server.`,
        );
      }
      await mkdir(dirname(filePath), { recursive: true });
      const handle = await open(tempPath, "wx", 0o600);
      try {
        await handle.writeFile(`${JSON.stringify(next, null, 2)}\n`, "utf8");
        await handle.sync();
      } finally {
        await handle.close();
      }
      await renameWithRetry(tempPath, filePath);
      known = await identity();
    } catch (error) {
      await unlink(tempPath).catch(() => undefined);
      if (error instanceof MockDatabaseError) throw error;
      throw new MockDatabaseError(`Could not save the mock database to ${filePath}: ${(error as Error).message}`, {
        cause: error,
      });
    }
  }

  async function load(): Promise<MockDatabaseState> {
    if (state) return state;
    if (mode === "memory") {
      state = options.seed();
      return state;
    }

    let text: string;
    try {
      text = await readFile(filePath, "utf8");
    } catch (error) {
      if (errorCode(error) !== "ENOENT") {
        throw new MockDatabaseError(`Could not read ${filePath}: ${(error as Error).message}`, { cause: error });
      }
      const seeded = options.seed();
      await persist(seeded);
      state = seeded;
      return state;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new MockDatabaseError(`${filePath} is not valid JSON and was left untouched. ${RESET_HINT}`, { cause: error });
    }
    if (!isMockState(parsed)) {
      const version = (parsed as { schemaVersion?: unknown } | null)?.schemaVersion;
      throw new MockDatabaseError(
        `${filePath} has an unsupported format (schemaVersion ${String(version)}, expected ${MOCK_SCHEMA_VERSION}) ` +
          `and was left untouched. ${RESET_HINT}`,
      );
    }
    known = await identity();
    state = parsed;
    return state;
  }

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const run = queue.then(operation, operation);
    queue = run.catch(() => undefined);
    return run;
  }

  return {
    mode,
    read(fn) {
      return enqueue(async () => structuredClone(fn(await load())));
    },
    transaction(fn) {
      return enqueue(async () => {
        const draft = structuredClone(await load());
        const result = fn(draft);
        await persist(draft); // throws -> the draft is discarded (rollback)
        state = draft;
        return structuredClone(result);
      });
    },
    resetToSeed() {
      return enqueue(async () => {
        if (mode !== "memory") throw new MockDatabaseError(`Only an in-memory mock database can be reset while running. ${RESET_HINT}`);
        state = options.seed();
      });
    },
  };
}
