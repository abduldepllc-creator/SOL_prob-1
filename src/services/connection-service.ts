import type { Repositories } from "@/data/repositories";
import { maskReferenceNumber } from "@/domain/connections/reference-number";
import {
  registersForMeteringMode,
  type ConnectionRecord,
  type ConnectionRecordPatch,
  type ConnectionStatus,
  type MeterRecord,
  type MeterRegisterKind,
  type MeterType,
  type MeteringMode,
  type ResidentialStatus,
  type ProtectedReferenceNumber,
} from "@/domain/connections/types";
import type { Provider, TariffCategory } from "@/domain/providers/types";
import { validate } from "@/lib/validation";
import {
  connectionStatusSchema,
  createConnectionSchema,
  entityIdSchema,
  updateConnectionSchema,
} from "@/lib/validation/connection-schemas";
import { err, ok, type Result } from "@/types/result";

/** The connection's active meter, as the UI sees it. */
export interface MeterView {
  id: string;
  serialNumber: string | null;
  meteringMode: MeteringMode;
  /** Registers a reading of this meter must capture (derived from meteringMode). */
  registers: readonly MeterRegisterKind[];
  multiplier: string;
  installedAt: string | null;
  /**
   * True once the meter has readings: metering mode and multiplier can then
   * only change through "Correct meter settings" (recorded) or "Replace meter".
   */
  settingsLocked: boolean;
}

/** What the UI receives. The reference number is only ever masked. */
export interface ConnectionView {
  id: string;
  nickname: string;
  provider: Pick<Provider, "id" | "code" | "name"> | null;
  tariffCategory: Pick<TariffCategory, "id" | "code" | "name"> | null;
  referenceNumberMasked: string;
  meterType: MeterType;
  sanctionedLoadKw: string | null;
  residentialStatus: ResidentialStatus | null;
  residentialStatusConfirmedAt: string | null;
  /** Unconfirmed hint from a retired sub-category, shown until the user confirms a status. */
  residentialStatusHint: ResidentialStatus | null;
  isPrepaid: boolean;
  hasNetMetering: boolean;
  /** Null only if the active meter was removed without a replacement. */
  meter: MeterView | null;
  status: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionSummary {
  total: number;
  active: number;
  inactive: number;
}

export interface ConnectionFormOptions {
  providers: Provider[];
  tariffCategories: TariffCategory[];
}

export interface ConnectionServiceDependencies {
  repos: Pick<Repositories, "connections" | "meters" | "providers" | "tariffCategories" | "readings">;
  /** Removes stored files after a connection (and its documents) was deleted. */
  documents?: { removeFiles(documents: readonly { storagePath: string }[]): Promise<void> };
  protector: {
    protect(raw: string, context: { userId: string; connectionId: string }): ProtectedReferenceNumber;
  };
  /** Generates connection ids. The id is needed before insert: the ciphertext is bound to it. */
  newId?: () => string;
  /** Clock for the residential-status confirmation time. */
  now?: () => string;
}

const NOT_FOUND = "Connection not found.";

function toMeterView(meter: MeterRecord | undefined, lockedMeterIds: ReadonlySet<string>): MeterView | null {
  if (!meter) return null;
  return {
    id: meter.id,
    serialNumber: meter.serialNumber,
    meteringMode: meter.meteringMode,
    registers: registersForMeteringMode(meter.meteringMode),
    multiplier: meter.multiplier,
    installedAt: meter.installedAt,
    settingsLocked: lockedMeterIds.has(meter.id),
  };
}

export function createConnectionService({
  repos,
  protector,
  documents,
  newId = () => crypto.randomUUID(),
  now = () => new Date().toISOString(),
}: ConnectionServiceDependencies) {
  /** Meters that already have readings (their settings are locked). */
  async function lockedMeters(userId: string, connectionId?: string): Promise<Set<string>> {
    const readings = connectionId
      ? await repos.readings.listByConnection(userId, connectionId)
      : await repos.readings.listByUser(userId);
    return new Set(readings.map((r) => r.meterId));
  }

  async function lookups() {
    const [providers, categories] = await Promise.all([
      repos.providers.listActive(),
      repos.tariffCategories.listActive(),
    ]);
    return {
      provider: new Map(providers.map((p) => [p.id, p])),
      category: new Map(categories.map((c) => [c.id, c])),
    };
  }

  function toView(
    record: ConnectionRecord,
    maps: Awaited<ReturnType<typeof lookups>>,
    activeMeter: MeterRecord | undefined,
    locked: ReadonlySet<string>,
  ): ConnectionView {
    const provider = maps.provider.get(record.providerId);
    const category = maps.category.get(record.tariffCategoryId);
    return {
      id: record.id,
      nickname: record.nickname,
      provider: provider ? { id: provider.id, code: provider.code, name: provider.name } : null,
      tariffCategory: category ? { id: category.id, code: category.code, name: category.name } : null,
      referenceNumberMasked: maskReferenceNumber(record.referenceNumber.last4),
      meterType: record.meterType,
      sanctionedLoadKw: record.sanctionedLoadKw,
      residentialStatus: record.residentialStatus,
      residentialStatusConfirmedAt: record.residentialStatusConfirmedAt,
      residentialStatusHint: record.residentialStatusHint,
      isPrepaid: record.isPrepaid,
      hasNetMetering: record.hasNetMetering,
      meter: toMeterView(activeMeter, locked),
      status: record.status,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    };
  }

  /** Reference rows must exist and be active (inactive ones may only be kept, not newly chosen). */
  async function checkReferences(
    providerId: string,
    tariffCategoryId: string,
    current?: ConnectionRecord,
  ): Promise<Result<TariffCategory>> {
    const [provider, category] = await Promise.all([
      repos.providers.getById(providerId),
      repos.tariffCategories.getById(tariffCategoryId),
    ]);
    if (!provider || (!provider.isActive && current?.providerId !== providerId)) {
      return err("VALIDATION", "Please correct the highlighted fields.", {
        providerId: ["Select your electricity provider."],
      });
    }
    if (!category || (!category.isActive && current?.tariffCategoryId !== tariffCategoryId)) {
      return err("VALIDATION", "Please correct the highlighted fields.", {
        tariffCategoryId: ["Select the tariff category shown on your bill."],
      });
    }
    return ok(category);
  }

  /**
   * Residential status, prepaid and net metering. The status is what the user
   * confirms from their bill (never derived); its confirmation time changes
   * only when the user sets or changes it. A confirmed status replaces any
   * hint carried over from a retired sub-category. Non-residential
   * connections have no residential status.
   */
  function tariffFields(
    data: { residentialStatus: ResidentialStatus | null; isPrepaid: boolean; hasNetMetering: boolean },
    category: TariffCategory,
    current?: ConnectionRecord,
  ) {
    const status = category.sector === "residential" ? data.residentialStatus : null;
    const confirmedAt =
      status === null ? null : current?.residentialStatus === status && current.residentialStatusConfirmedAt !== null ? current.residentialStatusConfirmedAt : now();
    return {
      residentialStatus: status,
      residentialStatusConfirmedAt: confirmedAt,
      residentialStatusHint: status === null ? (current?.residentialStatusHint ?? null) : null,
      isPrepaid: data.isPrepaid,
      hasNetMetering: data.hasNetMetering,
    };
  }

  async function single(userId: string, record: Result<ConnectionRecord>): Promise<Result<ConnectionView>> {
    if (!record.ok) return record;
    const [maps, meters, locked] = await Promise.all([
      lookups(),
      repos.meters.listByConnection(userId, record.value.id),
      lockedMeters(userId, record.value.id),
    ]);
    return ok(toView(record.value, maps, meters.find((m) => m.removedAt === null), locked));
  }

  return {
    async list(userId: string): Promise<ConnectionView[]> {
      const [records, maps, activeMeters, locked] = await Promise.all([
        repos.connections.listByUser(userId),
        lookups(),
        repos.meters.listActiveByUser(userId),
        lockedMeters(userId),
      ]);
      const meterByConnection = new Map(activeMeters.map((m) => [m.connectionId, m]));
      return records
        .sort(
          (a, b) =>
            Number(a.status !== "active") - Number(b.status !== "active") ||
            a.createdAt.localeCompare(b.createdAt),
        )
        .map((r) => toView(r, maps, meterByConnection.get(r.id), locked));
    },

    async summarize(userId: string): Promise<ConnectionSummary> {
      const records = await repos.connections.listByUser(userId);
      const active = records.filter((r) => r.status === "active").length;
      return { total: records.length, active, inactive: records.length - active };
    },

    async get(userId: string, id: string): Promise<Result<ConnectionView>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      return single(userId, await repos.connections.getById(userId, id));
    },

    async getFormOptions(): Promise<ConnectionFormOptions> {
      const [providers, tariffCategories] = await Promise.all([
        repos.providers.listActive(),
        repos.tariffCategories.listActive(),
      ]);
      return { providers, tariffCategories };
    },

    async create(userId: string, input: unknown): Promise<Result<ConnectionView>> {
      const parsed = validate(createConnectionSchema, input);
      if (!parsed.ok) return parsed;
      const data = parsed.value;

      const refs = await checkReferences(data.providerId, data.tariffCategoryId);
      if (!refs.ok) return refs;

      // The connection and its first meter are created in one atomic write.
      const id = newId();
      const created = await repos.connections.create(
        userId,
        {
          id,
          providerId: data.providerId,
          tariffCategoryId: data.tariffCategoryId,
          nickname: data.nickname,
          referenceNumber: protector.protect(data.referenceNumber, { userId, connectionId: id }),
          meterType: data.meterType,
          sanctionedLoadKw: data.sanctionedLoadKw,
          status: data.status,
          ...tariffFields(data, refs.value),
        },
        { meteringMode: data.meteringMode, multiplier: data.meterMultiplier, serialNumber: null, installedAt: null },
      );
      return single(userId, created);
    },

    async update(userId: string, id: string, input: unknown): Promise<Result<ConnectionView>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      const current = await repos.connections.getById(userId, id);
      if (!current.ok) return current;

      const parsed = validate(updateConnectionSchema, input);
      if (!parsed.ok) return parsed;
      const data = parsed.value;

      const refs = await checkReferences(data.providerId, data.tariffCategoryId, current.value);
      if (!refs.ok) return refs;

      const patch: ConnectionRecordPatch = {
        providerId: data.providerId,
        tariffCategoryId: data.tariffCategoryId,
        nickname: data.nickname,
        meterType: data.meterType,
        sanctionedLoadKw: data.sanctionedLoadKw,
        status: data.status,
        ...tariffFields(data, refs.value, current.value),
      };
      if (data.referenceNumber) {
        patch.referenceNumber = protector.protect(data.referenceNumber, { userId, connectionId: id });
      }

      // Metering mode and multiplier on the form correct the active meter in
      // place, but only while it has no readings (historical usage must not
      // change silently). After that the repository refuses a change with
      // CONFLICT; the UI offers "Correct meter settings" or "Replace meter".
      const meterPatch = { meteringMode: data.meteringMode, multiplier: data.meterMultiplier };
      return single(userId, await repos.connections.update(userId, id, patch, meterPatch));
    },

    async setStatus(userId: string, id: string, status: unknown): Promise<Result<ConnectionView>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      const parsed = connectionStatusSchema.safeParse(status);
      if (!parsed.success) return err("VALIDATION", "Unknown connection status.");
      return single(userId, await repos.connections.update(userId, id, { status: parsed.data }));
    },

    async remove(userId: string, id: string): Promise<Result<{ id: string }>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      const removed = await repos.connections.delete(userId, id);
      if (!removed.ok) return removed;
      await documents?.removeFiles(removed.value.documents);
      return ok({ id });
    },
  };
}

export type ConnectionService = ReturnType<typeof createConnectionService>;
