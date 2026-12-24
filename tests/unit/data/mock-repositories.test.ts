import { randomUUID } from "node:crypto";

import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { MockDatabaseError, type MockDatabase } from "@/data/mock/mock-database";
import { createMockRepositories } from "@/data/mock/mock-repositories";
import type { NewConnectionRecord, NewMeterRecord } from "@/domain/connections/types";

import { createTestContext, createTestProtector } from "../../support/test-repositories";

const [demo, neighbour] = DEMO_ACCOUNTS;
type Protector = ReturnType<typeof createTestProtector>;

const FIRST_METER: NewMeterRecord = { meteringMode: "standard", multiplier: "1.0000", serialNumber: null, installedAt: null };

function newConnection(userId: string, reference: string, protector: Protector, id: string = randomUUID()): NewConnectionRecord {
  return {
    id,
    providerId: "b1000000-0000-4000-8000-000000000001",
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    nickname: "Test connection",
    referenceNumber: protector.protect(reference, { userId, connectionId: id }),
    meterType: "single_phase",
    sanctionedLoadKw: null,
    status: "active",
  };
}

describe("mock auth repository", () => {
  it("signs in with demo credentials and exposes only id + email", async () => {
    const { repos, sessionStore } = createTestContext();
    const result = await repos.auth.signInWithPassword({ email: "DEMO@bijliwise.test ", password: demo.password });
    expect(result).toEqual({ ok: true, value: { id: demo.id, email: demo.email } });
    expect(sessionStore.token).toBeTruthy();
    expect(await repos.auth.getSessionUser()).toEqual({ id: demo.id, email: demo.email });
  });

  it("returns the same generic error for unknown email and wrong password", async () => {
    const { repos, sessionStore } = createTestContext();
    const wrongPassword = await repos.auth.signInWithPassword({ email: demo.email, password: "nope" });
    const unknownEmail = await repos.auth.signInWithPassword({ email: "nobody@bijliwise.test", password: "nope" });
    expect(wrongPassword.ok || unknownEmail.ok).toBe(false);
    if (!wrongPassword.ok && !unknownEmail.ok) {
      expect(wrongPassword.error).toEqual(unknownEmail.error);
    }
    expect(sessionStore.token).toBeUndefined();
  });

  it("signs out and ignores tampered sessions", async () => {
    const { repos, sessionStore } = createTestContext();
    await repos.auth.signInWithPassword({ email: demo.email, password: demo.password });
    sessionStore.token = `${sessionStore.token}x`;
    expect(await repos.auth.getSessionUser()).toBeNull();
    await repos.auth.signOut();
    expect(sessionStore.token).toBeUndefined();
  });
});

describe("mock connection repository — ownership", () => {
  it("lists only the caller's connections", async () => {
    const { repos } = createTestContext();
    const mine = await repos.connections.listByUser(demo.id);
    const theirs = await repos.connections.listByUser(neighbour.id);
    expect(mine.length).toBe(2);
    expect(theirs.length).toBe(1);
    expect(mine.every((c) => c.userId === demo.id)).toBe(true);
  });

  it("hides another user's connection as NOT_FOUND for read, update and delete", async () => {
    const { repos } = createTestContext();
    const [theirs] = await repos.connections.listByUser(neighbour.id);

    const read = await repos.connections.getById(demo.id, theirs.id);
    const update = await repos.connections.update(demo.id, theirs.id, { nickname: "hijacked" });
    const remove = await repos.connections.delete(demo.id, theirs.id);
    for (const result of [read, update, remove]) {
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.code).toBe("NOT_FOUND");
    }
    const unchanged = await repos.connections.getById(neighbour.id, theirs.id);
    expect(unchanged.ok && unchanged.value.nickname).toBe("Neighbour flat (Demo)");
  });

  it("never lets a patch change ownership or identity", async () => {
    const { repos } = createTestContext();
    const [mine] = await repos.connections.listByUser(demo.id);
    const patch = { nickname: "Renamed", userId: neighbour.id, id: "x" } as never;
    const result = await repos.connections.update(demo.id, mine.id, patch);
    expect(result.ok && result.value).toMatchObject({ id: mine.id, userId: demo.id, nickname: "Renamed" });
    expect((await repos.connections.listByUser(neighbour.id)).length).toBe(1);
  });

  it("supports full CRUD and enforces per-user reference uniqueness", async () => {
    const { repos, protector } = createTestContext();

    const created = await repos.connections.create(demo.id, newConnection(demo.id, "1111 2222 3333", protector), FIRST_METER);
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const duplicate = await repos.connections.create(demo.id, newConnection(demo.id, "1111-2222-3333", protector), FIRST_METER);
    expect(!duplicate.ok && duplicate.error.code).toBe("CONFLICT");

    // A different user may track the same connection (e.g. family members).
    const otherUser = await repos.connections.create(neighbour.id, newConnection(neighbour.id, "1111 2222 3333", protector), FIRST_METER);
    expect(otherUser.ok).toBe(true);

    const updated = await repos.connections.update(demo.id, created.value.id, { status: "inactive" });
    expect(updated.ok && updated.value.status).toBe("inactive");

    expect((await repos.connections.delete(demo.id, created.value.id)).ok).toBe(true);
    expect((await repos.connections.getById(demo.id, created.value.id)).ok).toBe(false);
  });

  it("rejects unknown provider references like a foreign key would", async () => {
    const { repos, protector } = createTestContext();
    const data = { ...newConnection(demo.id, "9999 8888 7777", protector), providerId: "b1000000-0000-4000-8000-000000000999" };
    const result = await repos.connections.create(demo.id, data, FIRST_METER);
    expect(!result.ok && result.error.code).toBe("VALIDATION");
  });

  it("stores reference numbers only in protected form", async () => {
    const { db } = createTestContext();
    const raw = JSON.stringify(await db.read((s) => s.connections));
    expect(raw).not.toMatch(/DEMO ?0000 ?0000 ?1001/);
    expect(raw).not.toContain("DEMO000000001001");
  });
});

describe("mock meters (audit I7)", () => {
  it("creates the first meter in the same write as the connection", async () => {
    const { repos, protector, db } = createTestContext();
    const created = await repos.connections.create(demo.id, newConnection(demo.id, "1212 3434 5656", protector), {
      ...FIRST_METER,
      meteringMode: "time_of_use",
      multiplier: "2.5000",
    });
    if (!created.ok) throw new Error("create failed");
    const meters = await repos.meters.listByConnection(demo.id, created.value.id);
    expect(meters).toHaveLength(1);
    expect(meters[0]).toMatchObject({ userId: demo.id, meteringMode: "time_of_use", multiplier: "2.5000", removedAt: null });

    // A rejected create (duplicate) leaves no orphan meter behind.
    const before = await db.read((s) => s.meters.length);
    const duplicate = await repos.connections.create(demo.id, newConnection(demo.id, "1212-3434-5656", protector), FIRST_METER);
    expect(duplicate.ok).toBe(false);
    expect(await db.read((s) => s.meters.length)).toBe(before);
  });

  it("seeds exactly one active meter per demo connection", async () => {
    const { db } = createTestContext();
    const state = await db.read((s) => s);
    for (const c of state.connections) {
      expect(state.meters.filter((m) => m.connectionId === c.id && m.removedAt === null)).toHaveLength(1);
    }
  });

  it("corrects the active meter in place on update while it has no readings", async () => {
    const { repos, protector } = createTestContext();
    const created = await repos.connections.create(demo.id, newConnection(demo.id, "4444 5555 6666", protector), FIRST_METER);
    if (!created.ok) throw new Error("setup");
    const id = created.value.id;
    const result = await repos.connections.update(demo.id, id, { nickname: "Fresh" }, { meteringMode: "time_of_use", multiplier: "3.0000" });
    expect(result.ok).toBe(true);
    const meters = await repos.meters.listByConnection(demo.id, id);
    expect(meters).toHaveLength(1);
    expect(meters[0]).toMatchObject({ meteringMode: "time_of_use", multiplier: "3.0000" });
  });

  it("locks metering mode and multiplier once the meter has readings (Phase 2 item A)", async () => {
    const { repos } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    const [active] = (await repos.meters.listByConnection(demo.id, home.id)).filter((m) => m.removedAt === null);
    const changed = await repos.connections.update(demo.id, home.id, { nickname: "Home" }, { multiplier: "2.0000" });
    expect(!changed.ok && changed.error.code).toBe("CONFLICT");
    const mode = await repos.connections.update(demo.id, home.id, { nickname: "Home" }, { meteringMode: "time_of_use" });
    expect(!mode.ok && mode.error.code).toBe("CONFLICT");
    // Saving the same values (the edit form always sends them) is still allowed.
    const same = await repos.connections.update(demo.id, home.id, { nickname: "Home renamed" }, { meteringMode: active.meteringMode, multiplier: active.multiplier });
    expect(same.ok).toBe(true);
    const [after] = (await repos.meters.listByConnection(demo.id, home.id)).filter((m) => m.removedAt === null);
    expect(after).toMatchObject({ meteringMode: active.meteringMode, multiplier: active.multiplier });
  });

  it("never returns another user's meters", async () => {
    const { repos } = createTestContext();
    const [theirs] = await repos.connections.listByUser(neighbour.id);
    expect(await repos.meters.listByConnection(demo.id, theirs.id)).toEqual([]);
    expect((await repos.meters.listActiveByUser(demo.id)).every((m) => m.userId === demo.id)).toBe(true);
  });

  it("deletes a connection's meters with it", async () => {
    const { repos, db } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    await repos.connections.delete(demo.id, home.id);
    expect(await db.read((s) => s.meters.filter((m) => m.connectionId === home.id).length)).toBe(0);
  });

  it("rejects ids chosen by the caller that are malformed or already used", async () => {
    const { repos, protector } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    const reused = await repos.connections.create(demo.id, newConnection(demo.id, "5555 6666 7777", protector, home.id), FIRST_METER);
    expect(!reused.ok && reused.error.code).toBe("CONFLICT");
    const malformed = await repos.connections.create(demo.id, newConnection(demo.id, "5555 6666 7778", protector, "x"), FIRST_METER);
    expect(!malformed.ok && malformed.error.code).toBe("VALIDATION");
  });
});

describe("mock repository writes when saving fails (audit I5)", () => {
  it("returns UNAVAILABLE instead of success", async () => {
    const { db: realDb, repos: realRepos } = createTestContext();
    const [home] = await realRepos.connections.listByUser(demo.id);
    const failingDb: MockDatabase = {
      mode: "file",
      read: (fn) => realDb.read(fn),
      transaction: () => Promise.reject(new MockDatabaseError("disk full")),
      resetToSeed: () => Promise.reject(new MockDatabaseError("not in tests")),
    };
    const errors: string[] = [];
    const repos = createMockRepositories({
      db: failingDb,
      sessionStore: { get: async () => undefined, set: async () => undefined, clear: async () => undefined },
      session: { create: () => "", verify: () => null, ttlSeconds: 1 },
      passwords: { verify: () => false, dummyHash: "" },
      logger: { error: (m: string) => errors.push(m) },
    });
    const result = await repos.connections.update(demo.id, home.id, { nickname: "Not saved" });
    expect(!result.ok && result.error.code).toBe("UNAVAILABLE");
    expect(errors.join()).toMatch(/disk full/);
    const stored = await realRepos.connections.getById(demo.id, home.id);
    expect(stored.ok && stored.value.nickname).toBe("Home (Demo)");
  });
});

describe("repository surface", () => {
  it("no longer exposes the unused fingerprint lookup (audit M4)", () => {
    const { repos } = createTestContext();
    expect("existsWithReferenceFingerprint" in repos.connections).toBe(false);
  });

  it("stores ciphertext that only decrypts for its own user and connection", async () => {
    const { repos, protector } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    expect(protector.reveal(home.referenceNumber.ciphertext, { userId: demo.id, connectionId: home.id })).toBe("DEMO000000001001");
    expect(() => protector.reveal(home.referenceNumber.ciphertext, { userId: neighbour.id, connectionId: home.id })).toThrow();
    expect(home.referenceNumber.fingerprintKeyVersion).toBe("h1");
  });
});

describe("reference repositories", () => {
  it("lists the twelve supported providers in order (TESCO and HAZECO added, no DESCO)", async () => {
    const { repos } = createTestContext();
    const providers = await repos.providers.listActive();
    expect(providers.map((p) => p.code)).toEqual([
      "LESCO", "K-ELECTRIC", "FESCO", "IESCO", "MEPCO", "GEPCO", "HESCO", "SEPCO", "PESCO", "QESCO", "TESCO", "HAZECO",
    ]);
  });

  it("no longer offers the retired residential sub-categories for new connections, but still resolves them", async () => {
    const { repos } = createTestContext();
    const active = (await repos.tariffCategories.listActive()).map((c) => c.code);
    expect(active).not.toContain("RESIDENTIAL_PROTECTED");
    expect(active).not.toContain("RESIDENTIAL_NON_PROTECTED");
    expect(active).not.toContain("RESIDENTIAL_LIFELINE");
    expect(active).toContain("RESIDENTIAL");
    expect((await repos.tariffCategories.getById("c1000000-0000-4000-8000-000000000002"))?.isActive).toBe(false);
  });
});

describe("mock alert dismissal repository (mirrors migration 0022)", () => {
  it("records a dismissal for the owner only, at most twice per alert", async () => {
    const { repos } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    const first = await repos.alertDismissals.dismiss(demo.id, home.id, "bill_due:abc", 1);
    expect(first).toMatchObject({ ok: true, value: { userId: demo.id, connectionId: home.id, alertKey: "bill_due:abc", severity: 1, dismissCount: 1 } });
    const second = await repos.alertDismissals.dismiss(demo.id, home.id, "bill_due:abc", 2);
    expect(second).toMatchObject({ ok: true, value: { severity: 2, dismissCount: 2 } });
    expect(await repos.alertDismissals.dismiss(demo.id, home.id, "bill_due:abc", 3)).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    expect(await repos.alertDismissals.listByUser(demo.id)).toHaveLength(1);
  });

  it("another user can neither dismiss on, nor see, the owner's connection", async () => {
    const { repos } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    expect(await repos.alertDismissals.dismiss(neighbour.id, home.id, "bill_due:abc", 1)).toMatchObject({ ok: false, error: { code: "NOT_FOUND" } });
    await repos.alertDismissals.dismiss(demo.id, home.id, "bill_due:abc", 1);
    expect(await repos.alertDismissals.listByUser(neighbour.id)).toEqual([]);
  });

  it("refuses a malformed key or severity", async () => {
    const { repos } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    for (const [key, severity] of [["Bill:1", 1], ["bill_due:", 1], ["bill_due:x", 0], ["bill_due:x", 10], ["bill_due:x", 1.5]] as const) {
      expect(await repos.alertDismissals.dismiss(demo.id, home.id, key, severity)).toMatchObject({ ok: false, error: { code: "VALIDATION" } });
    }
  });

  it("removing the connection removes its dismissals", async () => {
    const { repos } = createTestContext();
    const [home] = await repos.connections.listByUser(demo.id);
    await repos.alertDismissals.dismiss(demo.id, home.id, "bill_due:abc", 1);
    expect((await repos.connections.delete(demo.id, home.id)).ok).toBe(true);
    expect(await repos.alertDismissals.listByUser(demo.id)).toEqual([]);
  });
});
