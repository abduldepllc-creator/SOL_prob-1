import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  createMockDatabase,
  MOCK_SCHEMA_VERSION,
  type MockDatabaseState,
} from "@/data/mock/mock-database";

function emptyState(): MockDatabaseState {
  return { schemaVersion: MOCK_SCHEMA_VERSION, notice: "test", seededAt: "2026-01-01T00:00:00.000Z", users: [], profiles: [], connections: [] };
}

const dirs: string[] = [];
function tempFile() {
  const dir = mkdtempSync(join(tmpdir(), "bijliwise-mockdb-"));
  dirs.push(dir);
  return join(dir, "nested", "mock-db.json");
}

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("mock database", () => {
  it("seeds and persists to a JSON file, then reloads it", async () => {
    const filePath = tempFile();
    const db = createMockDatabase({ persistence: "file", filePath, seed: emptyState });
    await db.transaction((s) => {
      s.users.push({ id: "u1", email: "a@b.test", passwordHash: "x", createdAt: "now" });
    });
    expect(JSON.parse(readFileSync(filePath, "utf8")).users).toHaveLength(1);

    const reloaded = createMockDatabase({ persistence: "file", filePath, seed: emptyState });
    expect(await reloaded.read((s) => s.users.length)).toBe(1);
  });

  it("rolls back a transaction that throws", async () => {
    const db = createMockDatabase({ persistence: "memory", filePath: "x", seed: emptyState });
    await expect(
      db.transaction((s) => {
        s.users.push({ id: "u1", email: "a@b.test", passwordHash: "x", createdAt: "now" });
        throw new Error("boom");
      }),
    ).rejects.toThrow("boom");
    expect(await db.read((s) => s.users.length)).toBe(0);
  });

  it("returns copies so callers cannot mutate stored records", async () => {
    const db = createMockDatabase({ persistence: "memory", filePath: "x", seed: emptyState });
    const users = await db.read((s) => s.users);
    (users as unknown[]).push({});
    expect(await db.read((s) => s.users.length)).toBe(0);
  });

  it("serializes concurrent transactions without losing writes", async () => {
    const db = createMockDatabase({ persistence: "file", filePath: tempFile(), seed: emptyState });
    await Promise.all(
      Array.from({ length: 25 }, (_, i) =>
        db.transaction((s) => {
          s.users.push({ id: `u${i}`, email: `${i}@b.test`, passwordHash: "x", createdAt: "now" });
        }),
      ),
    );
    expect(await db.read((s) => s.users.length)).toBe(25);
  });

  it("backs up a corrupt file and re-seeds", async () => {
    const filePath = tempFile();
    const seeded = createMockDatabase({ persistence: "file", filePath, seed: emptyState });
    await seeded.read(() => null); // creates directory + file
    writeFileSync(filePath, "{ not json");
    const logger = { warn: vi.fn() };
    const db = createMockDatabase({ persistence: "file", filePath, seed: emptyState, logger });
    expect(await db.read((s) => s.schemaVersion)).toBe(MOCK_SCHEMA_VERSION);
    expect(logger.warn).toHaveBeenCalled();
  });

  it("falls back to memory when the file cannot be written", async () => {
    const dir = mkdtempSync(join(tmpdir(), "bijliwise-mockdb-"));
    dirs.push(dir);
    const blocker = join(dir, "blocker");
    writeFileSync(blocker, "a file, not a directory");
    const logger = { warn: vi.fn() };
    const db = createMockDatabase({ persistence: "file", filePath: join(blocker, "db.json"), seed: emptyState, logger });
    await db.transaction((s) => {
      s.users.push({ id: "u1", email: "a@b.test", passwordHash: "x", createdAt: "now" });
    });
    expect(db.mode).toBe("memory");
    expect(await db.read((s) => s.users.length)).toBe(1);
    expect(logger.warn).toHaveBeenCalledOnce();
  });
});
