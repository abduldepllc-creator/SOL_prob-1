import { randomUUID } from "node:crypto";

import { PROVIDERS } from "@/data/reference/providers";
import { TARIFF_CATEGORIES } from "@/data/reference/tariff-categories";
import type {
  AuthRepository,
  ConnectionRepository,
  MeterRepository,
  ProfileRepository,
  ProviderRepository,
  Repositories,
  TariffCategoryRepository,
  TariffRepository,
} from "@/data/repositories";
import type { AuthUser } from "@/domain/auth/types";
import type { TariffData } from "@/domain/tariffs/types";
import { findOverlappingMeter, METER_PERIOD_OVERLAP, nextFreeInstallDate } from "@/domain/connections/meter-periods";
import { CONNECTION_TARIFF_DEFAULTS, type ConnectionRecord, type MeterRecord, type NewMeterRecord } from "@/domain/connections/types";
import { err, ok, type Result } from "@/types/result";

import { createMockBillRepository } from "./mock-bill-repository";
import { createMockBudgetRepository } from "./mock-budget-repository";
import { createMockNextReadingRepository } from "./mock-next-reading-repository";
import { createMockAlertDismissalRepository } from "./mock-alert-dismissal-repository";
import { cascadeConnection, createMockContext } from "./mock-context";
import type { MockDatabase } from "./mock-database";
import { createMockDocumentRepository } from "./mock-document-repository";
import { createMockReadingRepository } from "./mock-reading-repository";
import { mockTariffData } from "./mock-tariff-data";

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
  newId?: () => string;
  logger?: Pick<Console, "error">;
  /** Tariff rows served by the mock adapter. Defaults to MOCK_TARIFF_DATA (see mock-tariff-data.ts). */
  tariffData?: TariffData;
}

const INVALID_CREDENTIALS = "The email or password you entered is incorrect.";
const CONNECTION_NOT_FOUND = "Connection not found.";
export const METER_SETTINGS_LOCKED =
  "The metering mode and multiplier are locked because this meter already has readings. Use \"Correct meter settings\" or \"Replace meter\" instead.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function createMockRepositories(deps: MockRepositoryDependencies): Repositories {
  const now = () => (deps.now ? deps.now() : new Date()).toISOString();
  const newId = deps.newId ?? randomUUID;
  const logger = deps.logger ?? console;
  const { db } = deps;

  /**
   * Runs a write. An error result or a failed save rolls back (the draft is
   * discarded); a failed save is reported as UNAVAILABLE — never as success.
   */
  const context = createMockContext({ db, now, newId, logger });
  const { write } = context;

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
      return write((s) => {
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

  function newMeter(userId: string, connectionId: string, data: NewMeterRecord, timestamp: string): MeterRecord {
    return {
      id: newId(),
      connectionId,
      userId,
      serialNumber: data.serialNumber,
      meteringMode: data.meteringMode,
      multiplier: data.multiplier,
      installedAt: data.installedAt,
      removedAt: null,
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  }

  const connections: ConnectionRepository = {
    async listByUser(userId) {
      return db.read((s) => s.connections.filter((c) => c.userId === userId));
    },
    async getById(userId, id) {
      const record = await db.read((s) => s.connections.find((c) => c.id === id && c.userId === userId));
      return record ? ok(record) : err("NOT_FOUND", CONNECTION_NOT_FOUND);
    },
    async create(userId, data, firstMeter) {
      const refs = checkReferences(data);
      if (!refs.ok) return refs;
      if (!UUID.test(data.id)) return err("VALIDATION", "Invalid connection id.");
      return write((s) => {
        if (!s.users.some((u) => u.id === userId)) return err("UNAUTHENTICATED", "Unknown user.");
        if (s.connections.some((c) => c.id === data.id)) return err("CONFLICT", "Connection id already exists.");
        if (
          s.connections.some(
            (c) => c.userId === userId && c.referenceNumber.fingerprint === data.referenceNumber.fingerprint,
          )
        ) {
          return duplicateReference();
        }
        const timestamp = now();
        const record: ConnectionRecord = { ...CONNECTION_TARIFF_DEFAULTS, ...data, userId, createdAt: timestamp, updatedAt: timestamp };
        // One transaction: the connection never exists without its first meter.
        s.connections.push(record);
        s.meters.push(newMeter(userId, record.id, firstMeter, timestamp));
        return ok(record);
      });
    },
    async update(userId, id, patch, activeMeter) {
      const refs = checkReferences(patch);
      if (!refs.ok) return refs;
      return write((s) => {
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
        const timestamp = now();
        // Ownership and identity columns can never be changed through a patch.
        Object.assign(record, patch, { id: record.id, userId: record.userId, createdAt: record.createdAt, updatedAt: timestamp });

        if (activeMeter) {
          const meter = s.meters.find((m) => m.connectionId === id && m.removedAt === null);
          const changesSettings =
            meter &&
            ((activeMeter.meteringMode !== undefined && activeMeter.meteringMode !== meter.meteringMode) ||
              (activeMeter.multiplier !== undefined && activeMeter.multiplier !== meter.multiplier));
          // Mirrors meters_lock_settings_with_readings: past usage must not change silently.
          if (changesSettings && s.readings.some((r) => r.meterId === meter.id)) {
            return err("CONFLICT", METER_SETTINGS_LOCKED, {
              meteringMode: [METER_SETTINGS_LOCKED],
              multiplier: [METER_SETTINGS_LOCKED],
            });
          }
          if (meter) {
            if (activeMeter.meteringMode !== undefined) meter.meteringMode = activeMeter.meteringMode;
            if (activeMeter.multiplier !== undefined) meter.multiplier = activeMeter.multiplier;
            meter.updatedAt = timestamp;
          } else if (activeMeter.meteringMode !== undefined && activeMeter.multiplier !== undefined) {
            // Starts where the last removed meter ended, so periods never overlap (migration 0013).
            const installedAt = nextFreeInstallDate(s.meters.filter((m) => m.connectionId === id));
            const created = newMeter(userId, id, { serialNumber: null, installedAt, meteringMode: activeMeter.meteringMode, multiplier: activeMeter.multiplier }, timestamp);
            if (findOverlappingMeter(s.meters, created)) return err("CONFLICT", METER_PERIOD_OVERLAP);
            s.meters.push(created);
          }
        }
        return ok(record);
      });
    },
    async delete(userId, id) {
      return write((s) => {
        const index = s.connections.findIndex((c) => c.id === id && c.userId === userId);
        if (index === -1) return err("NOT_FOUND", CONNECTION_NOT_FOUND);
        s.connections.splice(index, 1);
        // Mirrors ON DELETE CASCADE (meters, readings, bills, documents, …).
        const documents = cascadeConnection(s, id);
        return ok({ id, documents });
      });
    },
  };

  const meters: MeterRepository = {
    async listByConnection(userId, connectionId) {
      return db.read((s) =>
        s.meters
          .filter((m) => m.connectionId === connectionId && m.userId === userId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      );
    },
    async listActiveByUser(userId) {
      return db.read((s) => s.meters.filter((m) => m.userId === userId && m.removedAt === null));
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

  // The approved real rows, or the synthetic test data (mock-tariff-data.ts). Returns
  // drafts too, like a service-role read: callers must keep only approved rows.
  const tariffData = deps.tariffData ?? mockTariffData();
  const tariffs: TariffRepository = {
    async loadForProvider(providerId) {
      const copy = structuredClone(tariffData);
      return {
        synthetic: copy.synthetic,
        sources: copy.sources,
        versions: copy.versions.filter((v) => v.providerId === providerId),
        adjustments: copy.adjustments.filter((a) => a.providerIds.includes(providerId)),
        taxRules: copy.taxRules,
      };
    },
  };

  return {
    auth,
    profiles,
    connections,
    meters,
    providers,
    tariffCategories,
    tariffs,
    readings: createMockReadingRepository(context),
    bills: createMockBillRepository(context),
    documents: createMockDocumentRepository(context),
    budgets: createMockBudgetRepository(context),
    nextReadings: createMockNextReadingRepository(context),
    alertDismissals: createMockAlertDismissalRepository(context),
  };
}
