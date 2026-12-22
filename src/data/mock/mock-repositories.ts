import { randomUUID } from "node:crypto";

import { PROVIDERS } from "@/data/reference/providers";
import { TARIFF_CATEGORIES } from "@/data/reference/tariff-categories";
import type {
  AuthRepository,
  ConnectionRepository,
  ProfileRepository,
  ProviderRepository,
  Repositories,
  TariffCategoryRepository,
} from "@/data/repositories";
import type { AuthUser } from "@/domain/auth/types";
import type { ConnectionRecord } from "@/domain/connections/types";
import { err, ok, type Result } from "@/types/result";

import type { MockDatabase } from "./mock-database";

/** Where the mock auth adapter keeps its session token (a cookie in the app, memory in tests). */
export interface SessionStore {
  get(): Promise<string | undefined>;
  set(token: string, maxAgeSeconds: number): Promise<void>;
  clear(): Promise<void>;
}

export interface MockRepositoryDependencies {
  db: MockDatabase;
  sessionStore: SessionStore;
  session: {
    create(userId: string): string;
    verify(token: string | undefined): { sub: string } | null;
    ttlSeconds: number;
  };
  passwords: {
    verify(password: string, hash: string): boolean;
    /** A valid hash used to equalize timing when the email is unknown. */
    dummyHash: string;
  };
  now?: () => Date;
}

const INVALID_CREDENTIALS = "The email or password you entered is incorrect.";
const CONNECTION_NOT_FOUND = "Connection not found.";

export function createMockRepositories(deps: MockRepositoryDependencies): Repositories {
  const now = () => (deps.now ? deps.now() : new Date()).toISOString();
  const { db } = deps;

  const auth: AuthRepository = {
    async signInWithPassword({ email, password }) {
      const user = await db.read((s) => s.users.find((u) => u.email === email.trim().toLowerCase()));
      const valid = deps.passwords.verify(password, user?.passwordHash ?? deps.passwords.dummyHash);
      if (!user || !valid) return err("UNAUTHENTICATED", INVALID_CREDENTIALS);
      await deps.sessionStore.set(deps.session.create(user.id), deps.session.ttlSeconds);
      return ok<AuthUser>({ id: user.id, email: user.email });
    },
    async signOut() {
      await deps.sessionStore.clear();
    },
    async getSessionUser() {
      const payload = deps.session.verify(await deps.sessionStore.get());
      if (!payload) return null;
      const user = await db.read((s) => s.users.find((u) => u.id === payload.sub));
      return user ? { id: user.id, email: user.email } : null;
    },
  };

  const profiles: ProfileRepository = {
    async getByUserId(userId) {
      const profile = await db.read((s) => s.profiles.find((p) => p.id === userId));
      return profile ? ok(profile) : err("NOT_FOUND", "Profile not found.");
    },
    async update(userId, update) {
      return db.transaction((s) => {
        const profile = s.profiles.find((p) => p.id === userId);
        if (!profile) return err("NOT_FOUND", "Profile not found.");
        profile.fullName = update.fullName;
        profile.phone = update.phone;
        profile.updatedAt = now();
        return ok(profile);
      });
    },
  };

  /** Mirrors the database constraints the Supabase adapter would rely on. */
  function checkReferences(data: Partial<ConnectionRecord>): Result<true> {
    if (data.providerId !== undefined && !PROVIDERS.some((p) => p.id === data.providerId)) {
      return err("VALIDATION", "Unknown provider.", { providerId: ["Select a provider from the list."] });
    }
    if (
      data.tariffCategoryId !== undefined &&
      !TARIFF_CATEGORIES.some((c) => c.id === data.tariffCategoryId)
    ) {
      return err("VALIDATION", "Unknown tariff category.", {
        tariffCategoryId: ["Select a tariff category from the list."],
      });
    }
    return ok(true);
  }

  const duplicateReference = () =>
    err<ConnectionRecord>("CONFLICT", "You have already added a connection with this reference number.", {
      referenceNumber: ["You have already added a connection with this reference number."],
    });

  const connections: ConnectionRepository = {
    async listByUser(userId) {
      return db.read((s) => s.connections.filter((c) => c.userId === userId));
    },
    async getById(userId, id) {
      const record = await db.read((s) => s.connections.find((c) => c.id === id && c.userId === userId));
      return record ? ok(record) : err("NOT_FOUND", CONNECTION_NOT_FOUND);
    },
    async create(userId, data) {
      const refs = checkReferences(data);
      if (!refs.ok) return refs;
      return db.transaction((s) => {
        if (!s.users.some((u) => u.id === userId)) return err("UNAUTHENTICATED", "Unknown user.");
        if (
          s.connections.some(
            (c) => c.userId === userId && c.referenceNumber.fingerprint === data.referenceNumber.fingerprint,
          )
        ) {
          return duplicateReference();
        }
        const timestamp = now();
        const record: ConnectionRecord = { ...data, id: randomUUID(), userId, createdAt: timestamp, updatedAt: timestamp };
        s.connections.push(record);
        return ok(record);
      });
    },
    async update(userId, id, patch) {
      const refs = checkReferences(patch);
      if (!refs.ok) return refs;
      return db.transaction((s) => {
        const record = s.connections.find((c) => c.id === id && c.userId === userId);
        if (!record) return err("NOT_FOUND", CONNECTION_NOT_FOUND);
        if (
          patch.referenceNumber &&
          s.connections.some(
            (c) =>
              c.userId === userId &&
              c.id !== id &&
              c.referenceNumber.fingerprint === patch.referenceNumber!.fingerprint,
          )
        ) {
          return duplicateReference();
        }
        // Ownership and identity columns can never be changed through a patch.
        Object.assign(record, patch, { id: record.id, userId: record.userId, createdAt: record.createdAt, updatedAt: now() });
        return ok(record);
      });
    },
    async delete(userId, id) {
      return db.transaction((s) => {
        const index = s.connections.findIndex((c) => c.id === id && c.userId === userId);
        if (index === -1) return err("NOT_FOUND", CONNECTION_NOT_FOUND);
        s.connections.splice(index, 1);
        return ok({ id });
      });
    },
    async existsWithReferenceFingerprint(userId, fingerprint, excludeConnectionId) {
      return db.read((s) =>
        s.connections.some(
          (c) =>
            c.userId === userId &&
            c.id !== excludeConnectionId &&
            c.referenceNumber.fingerprint === fingerprint,
        ),
      );
    },
  };

  const byOrder = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;

  const providers: ProviderRepository = {
    async listActive() {
      return PROVIDERS.filter((p) => p.isActive).map((p) => ({ ...p })).sort(byOrder);
    },
    async getById(id) {
      const provider = PROVIDERS.find((p) => p.id === id);
      return provider ? { ...provider } : null;
    },
  };

  const tariffCategories: TariffCategoryRepository = {
    async listActive() {
      return TARIFF_CATEGORIES.filter((c) => c.isActive).map((c) => ({ ...c })).sort(byOrder);
    },
    async getById(id) {
      const category = TARIFF_CATEGORIES.find((c) => c.id === id);
      return category ? { ...category } : null;
    },
  };

  return { auth, profiles, connections, providers, tariffCategories };
}
