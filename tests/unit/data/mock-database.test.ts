import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMockDatabase,
  MOCK_SCHEMA_VERSION,
  MockDatabaseError,
  type MockDatabaseOptions,
  type MockDatabaseState,
} from "@/data/mock/mock-database";
import { isTestResetAllowed } from "@/data/mock/test-reset";

function emptyState(): MockDatabaseState {
  return {
    schemaVersion: MOCK_SCHEMA_VERSION,
    notice: "test",
    seededAt: "2026-01-01T00:00:00.000Z",
    users: [],
    profiles: [],
    connections: [],
    meters: [],
    readings: [],
    meterSettingCorrections: [],
    bills: [],
    documents: [],
    ocrExtractions: [],
    unitBudgets: [],
    nextReadingDates: [],
    alertDismissals: [],
  };
}

const user = (id: string) => ({ id, email: `${id}@b.test`, passwordHash: "x", createdAt: "now" });
const quiet = { warn: vi.fn() };

const dirs: string[] = [];
function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), "bijliwise-mockdb-"));
  dirs.push(dir);
  return join(dir, "nested", "mock-db.json");
}

function fileDb(filePath: string, extra: Partial<MockDatabaseOptions> = {}) {
  return createMockDatabase({ persistence: "file", filePath, seed: emptyState, logger: quiet, ...extra });
}

const usersOnDisk = (filePath: string) =>
  (JSON.parse(readFileSync(filePath, "utf8")) as MockDatabaseState).users.map((u) => u.id);

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("mock database", () => {
  it("seeds and persists to a JSON file, then reloads it", async () => {
    const filePath = tempFile();
    await fileDb(filePath).transaction((s) => {
      s.users.push(user("u1"));
    });
    expect(usersOnDisk(filePath)).toEqual(["u1"]);
    expect(await fileDb(filePath).read((s) => s.users.length)).toBe(1);
  });

  it("rolls back a transaction that throws", async () => {
    const db = createMockDatabase({ persistence: "memory", filePath: "x", seed: emptyState, logger: quiet });
    await expect(
      db.transaction((s) => {
        s.users.push(user("u1"));
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.read((s) => s.users.length)).toBe(0);
  });

  it("returns copies so callers cannot mutate stored records", async () => {
    const db = createMockDatabase({ persistence: "memory", filePath: "x", seed: emptyState, logger: quiet });
    const users = await db.read((s) => s.users);
    (users as unknown[]).push({});
    expect(await db.read((s) => s.users.length)).toBe(0);
  });

  it("serializes concurrent transactions without losing writes", async () => {
    const db = fileDb(tempFile());
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        db.transaction((s) => {
          s.users.push(user(`u${i}`));
        }),
      ),
    );
    expect(await db.read((s) => s.users.length)).toBe(25);
  });

  it("chooses memory mode only at startup, with a visible warning, and never writes a file", async () => {
    const filePath = tempFile();
    const logger = { warn: vi.fn() };
    const db = createMockDatabase({ persistence: "memory", filePath, seed: emptyState, logger });
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(logger.warn.mock.calls[0][0]).toMatch(/IN MEMORY/);
    await db.transaction((s) => {
      s.users.push(user("u1"));
    });
    expect(db.mode).toBe("memory");
    expect(existsSync(filePath)).toBe(false);
  });
});

describe("reset to the demo seed (end-to-end tests)", () => {
  it("memory mode: every record goes back to a fresh seed", async () => {
    const db = createMockDatabase({ persistence: "memory", filePath: "x", seed: emptyState, logger: quiet });
    await db.transaction((s) => {
      s.users.push(user("u1"));
    });
    await db.resetToSeed();
    expect(await db.read((s) => s.users.length)).toBe(0);
  });

  it("file mode: refused, and the file is left untouched", async () => {
    const filePath = tempFile();
    const db = fileDb(filePath);
    await db.transaction((s) => {
      s.users.push(user("u1"));
    });
    await expect(db.resetToSeed()).rejects.toThrow(MockDatabaseError);
    expect(usersOnDisk(filePath)).toEqual(["u1"]);
  });

  it("allowed only with the mock adapter in memory, the E2E flag, and never in production", () => {
    const ok = { nodeEnv: "development", dataAdapter: "mock", mockDbPersistence: "memory" };
    expect(isTestResetAllowed(ok, "1")).toBe(true);
    expect(isTestResetAllowed(ok, undefined)).toBe(false);
    expect(isTestResetAllowed(ok, "true")).toBe(false);
    expect(isTestResetAllowed({ ...ok, nodeEnv: "production" }, "1")).toBe(false);
    expect(isTestResetAllowed({ ...ok, mockDbPersistence: "file" }, "1")).toBe(false);
    expect(isTestResetAllowed({ ...ok, dataAdapter: "supabase" }, "1")).toBe(false);
  });
});

describe("mock database failure handling (audit I5)", () => {
  it("rejects a failed write, rolls it back and stays in file mode", async () => {
    const filePath = tempFile();
    let failRenames = false;
    const db = fileDb(filePath, {
      fileSystem: {
        rename: ((from, to) => (failRenames ? Promise.reject(Object.assign(new Error("disk full"), { code: "ENOSPC" })) : rename(from, to))) as typeof rename,
      },
    });
    await db.transaction((s) => {
      s.users.push(user("kept"));
    });

    failRenames = true;
    await expect(
      db.transaction((s) => {
        s.users.push(user("lost"));
      }),
    ).rejects.toBeInstanceOf(MockDatabaseError);

    expect(db.mode).toBe("file");
    expect(await db.read((s) => s.users.map((u) => u.id))).toEqual(["kept"]); // rolled back in memory
    expect(usersOnDisk(filePath)).toEqual(["kept"]); // and on disk
    expect(readdirSync(dirname(filePath)).filter((f) => f.endsWith(".tmp"))).toEqual([]); // temp file cleaned up
  });

  it("fails clearly when the location cannot be written at all", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bijliwise-mockdb-"));
    dirs.push(dir);
    const blocker = join(dir, "blocker");
    writeFileSync(blocker, "a file, not a directory");
    const db = fileDb(join(blocker, "db.json"));
    await expect(db.read(() => null)).rejects.toBeInstanceOf(MockDatabaseError);
    expect(db.mode).toBe("file");
  });

  it("retries a rename refused with EPERM/EBUSY, then succeeds atomically", async () => {
    const filePath = tempFile();
    let refusals = 0;
    const fsRename = vi.fn(((from, to) => {
      if (refusals-- > 0) return Promise.reject(Object.assign(new Error("locked"), { code: refusals % 2 ? "EPERM" : "EBUSY" }));
      return rename(from, to);
    }) as typeof rename);
    const db = fileDb(filePath, { fileSystem: { rename: fsRename }, renameRetryDelaysMs: [0, 0, 0] });
    await db.read(() => null); // seed
    fsRename.mockClear();
    refusals = 2;
    await db.transaction((s) => {
      s.users.push(user("u1"));
    });
    expect(fsRename).toHaveBeenCalledTimes(3);
    expect(usersOnDisk(filePath)).toEqual(["u1"]);
  });

  it("gives up after the retries instead of writing the file non-atomically", async () => {
    const filePath = tempFile();
    let locked = false;
    const fsRename = vi.fn(((from, to) =>
      locked ? Promise.reject(Object.assign(new Error("locked"), { code: "EPERM" })) : rename(from, to)) as typeof rename);
    const db = fileDb(filePath, { fileSystem: { rename: fsRename }, renameRetryDelaysMs: [0, 0, 0] });
    await db.transaction((s) => {
      s.users.push(user("kept"));
    });
    fsRename.mockClear();
    locked = true;
    await expect(
      db.transaction((s) => {
        s.users.push(user("lost"));
      }),
    ).rejects.toThrow(/Could not save the mock database/);
    expect(fsRename).toHaveBeenCalledTimes(4); // 1 attempt + 3 retries
    expect(usersOnDisk(filePath)).toEqual(["kept"]);
  });

  it("never re-seeds over a corrupt file", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    writeFileSync(filePath, "{ not json");
    const seed = vi.fn(emptyState);
    await expect(fileDb(filePath, { seed }).read(() => null)).rejects.toThrow(/not valid JSON[\s\S]*npm run mock:reset/);
    expect(seed).not.toHaveBeenCalled();
    expect(readFileSync(filePath, "utf8")).toBe("{ not json"); // left untouched
  });

  it("refuses a file from an older schema version without touching it", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    const old = JSON.stringify({ ...emptyState(), schemaVersion: 1, meters: undefined });
    writeFileSync(filePath, old);
    await expect(fileDb(filePath).read(() => null)).rejects.toThrow(
      new RegExp(`schemaVersion 1, expected ${MOCK_SCHEMA_VERSION}[\\s\\S]*mock:reset`),
    );
    expect(readFileSync(filePath, "utf8")).toBe(old);
  });

  it("refuses an older (schema version 2) file: it needs npm run mock:reset", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    const phase1 = JSON.stringify({ ...emptyState(), schemaVersion: 2, readings: undefined, bills: undefined });
    writeFileSync(filePath, phase1);
    await expect(fileDb(filePath).read(() => null)).rejects.toThrow(/schemaVersion 2, expected 7[\s\S]*mock:reset/);
    expect(readFileSync(filePath, "utf8")).toBe(phase1);
  });

  it("refuses a Phase 2 (schema version 3) file: Phase 3 added connection and bill fields", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    const phase2 = JSON.stringify({ ...emptyState(), schemaVersion: 3 });
    writeFileSync(filePath, phase2);
    await expect(fileDb(filePath).read(() => null)).rejects.toThrow(/schemaVersion 3, expected 7[\s\S]*mock:reset/);
    expect(readFileSync(filePath, "utf8")).toBe(phase2);
  });

  it("refuses a Phase 3 file without unit budgets (schema version 4): it needs npm run mock:reset", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    const phase3a = JSON.stringify({ ...emptyState(), schemaVersion: 4, unitBudgets: undefined });
    writeFileSync(filePath, phase3a);
    await expect(fileDb(filePath).read(() => null)).rejects.toThrow(/schemaVersion 4, expected 7[\s\S]*mock:reset/);
    expect(readFileSync(filePath, "utf8")).toBe(phase3a);
  });

  it("refuses a file without saved next reading dates (schema version 5): it needs npm run mock:reset", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    const phase3b = JSON.stringify({ ...emptyState(), schemaVersion: 5, nextReadingDates: undefined });
    writeFileSync(filePath, phase3b);
    await expect(fileDb(filePath).read(() => null)).rejects.toThrow(/schemaVersion 5, expected 7[\s\S]*mock:reset/);
    expect(readFileSync(filePath, "utf8")).toBe(phase3b);
  });

  it("refuses a file without alert dismissals (schema version 6): it needs npm run mock:reset", async () => {
    const filePath = tempFile();
    await fileDb(filePath).read(() => null);
    const phase4b = JSON.stringify({ ...emptyState(), schemaVersion: 6, alertDismissals: undefined });
    writeFileSync(filePath, phase4b);
    await expect(fileDb(filePath).read(() => null)).rejects.toThrow(/schemaVersion 6, expected 7[\s\S]*mock:reset/);
    expect(readFileSync(filePath, "utf8")).toBe(phase4b);
  });

  it("detects another process writing the same file instead of overwriting it (single-process only)", async () => {
    const filePath = tempFile();
    const a = fileDb(filePath);
    const b = fileDb(filePath);
    await a.read(() => null);
    await b.read(() => null);
    await a.transaction((s) => {
      s.users.push(user("A"));
    });
    await expect(
      b.transaction((s) => {
        s.users.push(user("B"));
      }),
    ).rejects.toThrow(/changed or removed outside this server/);
    expect(usersOnDisk(filePath)).toEqual(["A"]); // A's update is not lost
  });
});
