import type { Repositories } from "@/data/repositories";
import { maskReferenceNumber } from "@/domain/connections/reference-number";
import {
  registersForMeteringMode,
  type ConnectionRecord,
  type ConnectionRecordPatch,
  type ConnectionStatus,
  type MeterRegisterKind,
  type MeterType,
  type MeteringMode,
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

/** What the UI receives. The reference number is only ever masked. */
export interface ConnectionView {
  id: string;
  nickname: string;
  provider: Pick<Provider, "id" | "code" | "name"> | null;
  tariffCategory: Pick<TariffCategory, "id" | "code" | "name"> | null;
  referenceNumberMasked: string;
  meterType: MeterType;
  meteringMode: MeteringMode;
  registers: readonly MeterRegisterKind[];
  sanctionedLoadKw: string | null;
  meterMultiplier: string;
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
  repos: Pick<Repositories, "connections" | "providers" | "tariffCategories">;
  protector: {
    protect(raw: string): ProtectedReferenceNumber;
    fingerprint(raw: string): string;
  };
}

const NOT_FOUND = "Connection not found.";

export function createConnectionService({ repos, protector }: ConnectionServiceDependencies) {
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

  function toView(record: ConnectionRecord, maps: Awaited<ReturnType<typeof lookups>>): ConnectionView {
    const provider = maps.provider.get(record.providerId);
    const category = maps.category.get(record.tariffCategoryId);
    return {
      id: record.id,
      nickname: record.nickname,
      provider: provider ? { id: provider.id, code: provider.code, name: provider.name } : null,
      tariffCategory: category ? { id: category.id, code: category.code, name: category.name } : null,
      referenceNumberMasked: maskReferenceNumber(record.referenceNumber.last4),
      meterType: record.meterType,
      meteringMode: record.meteringMode,
      registers: registersForMeteringMode(record.meteringMode),
      sanctionedLoadKw: record.sanctionedLoadKw,
      meterMultiplier: record.meterMultiplier,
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
  ): Promise<Result<true>> {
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
    return ok(true);
  }

  async function single(record: Result<ConnectionRecord>): Promise<Result<ConnectionView>> {
    if (!record.ok) return record;
    return ok(toView(record.value, await lookups()));
  }

  return {
    async list(userId: string): Promise<ConnectionView[]> {
      const [records, maps] = await Promise.all([repos.connections.listByUser(userId), lookups()]);
      return records
        .sort(
          (a, b) =>
            Number(a.status !== "active") - Number(b.status !== "active") ||
            a.createdAt.localeCompare(b.createdAt),
        )
        .map((r) => toView(r, maps));
    },

    async summarize(userId: string): Promise<ConnectionSummary> {
      const records = await repos.connections.listByUser(userId);
      const active = records.filter((r) => r.status === "active").length;
      return { total: records.length, active, inactive: records.length - active };
    },

    async get(userId: string, id: string): Promise<Result<ConnectionView>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      return single(await repos.connections.getById(userId, id));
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

      const created = await repos.connections.create(userId, {
        providerId: data.providerId,
        tariffCategoryId: data.tariffCategoryId,
        nickname: data.nickname,
        referenceNumber: protector.protect(data.referenceNumber),
        meterType: data.meterType,
        meteringMode: data.meteringMode,
        sanctionedLoadKw: data.sanctionedLoadKw,
        meterMultiplier: data.meterMultiplier,
        status: data.status,
      });
      return single(created);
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
        meteringMode: data.meteringMode,
        sanctionedLoadKw: data.sanctionedLoadKw,
        meterMultiplier: data.meterMultiplier,
        status: data.status,
      };
      if (data.referenceNumber) patch.referenceNumber = protector.protect(data.referenceNumber);

      return single(await repos.connections.update(userId, id, patch));
    },

    async setStatus(userId: string, id: string, status: unknown): Promise<Result<ConnectionView>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      const parsed = connectionStatusSchema.safeParse(status);
      if (!parsed.success) return err("VALIDATION", "Unknown connection status.");
      return single(await repos.connections.update(userId, id, { status: parsed.data }));
    },

    async remove(userId: string, id: string): Promise<Result<{ id: string }>> {
      if (!entityIdSchema.safeParse(id).success) return err("NOT_FOUND", NOT_FOUND);
      return repos.connections.delete(userId, id);
    },
  };
}

export type ConnectionService = ReturnType<typeof createConnectionService>;
