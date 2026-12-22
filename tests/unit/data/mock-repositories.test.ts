import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import type { NewConnectionRecord } from "@/domain/connections/types";

import { createTestContext } from "../../support/test-repositories";

const [demo, neighbour] = DEMO_ACCOUNTS;

function newConnection(fingerprintSeed: string, protect: (raw: string) => NewConnectionRecord["referenceNumber"]): NewConnectionRecord {
  return {
    providerId: "b1000000-0000-4000-8000-000000000001",
    tariffCategoryId: "c1000000-0000-4000-8000-000000000001",
    nickname: "Test connection",
    referenceNumber: protect(fingerprintSeed),
    meterType: "single_phase",
    meteringMode: "standard",
    sanctionedLoadKw: null,
    meterMultiplier: "1.0000",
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
    const protect = (raw: string) => protector.protect(raw);

    const created = await repos.connections.create(demo.id, newConnection("1111 2222 3333", protect));
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const duplicate = await repos.connections.create(demo.id, newConnection("1111-2222-3333", protect));
    expect(!duplicate.ok && duplicate.error.code).toBe("CONFLICT");

    // A different user may track the same connection (e.g. family members).
    const otherUser = await repos.connections.create(neighbour.id, newConnection("1111 2222 3333", protect));
    expect(otherUser.ok).toBe(true);

    const updated = await repos.connections.update(demo.id, created.value.id, { status: "inactive" });
    expect(updated.ok && updated.value.status).toBe("inactive");

    expect((await repos.connections.delete(demo.id, created.value.id)).ok).toBe(true);
    expect((await repos.connections.getById(demo.id, created.value.id)).ok).toBe(false);
  });

  it("rejects unknown provider references like a foreign key would", async () => {
    const { repos, protector } = createTestContext();
    const data = { ...newConnection("9999 8888 7777", (r) => protector.protect(r)), providerId: "b1000000-0000-4000-8000-000000000999" };
    const result = await repos.connections.create(demo.id, data);
    expect(!result.ok && result.error.code).toBe("VALIDATION");
  });

  it("stores reference numbers only in protected form", async () => {
    const { db } = createTestContext();
    const raw = JSON.stringify(await db.read((s) => s.connections));
    expect(raw).not.toMatch(/DEMO ?0000 ?0000 ?1001/);
    expect(raw).not.toContain("DEMO000000001001");
  });
});

describe("reference repositories", () => {
  it("lists the ten supported providers in order", async () => {
    const { repos } = createTestContext();
    const providers = await repos.providers.listActive();
    expect(providers.map((p) => p.code)).toEqual([
      "LESCO", "K-ELECTRIC", "FESCO", "IESCO", "MEPCO", "GEPCO", "HESCO", "SEPCO", "PESCO", "QESCO",
    ]);
  });
});
