import type { Repositories } from "@/data/repositories";
import type { OcrExtractionRecord, ReferenceCheckResult } from "@/domain/bills/extraction";
import { findLayout } from "@/domain/bills/ocr/layouts";
import { reconcileBill, type BillWarning } from "@/domain/bills/reconcile";
import {
  BILL_TRACKED_FIELDS,
  type BillFieldSource,
  type BillLineItem,
  type BillRecord,
  type BillRegisterReading,
  type BillTrackedField,
} from "@/domain/bills/types";
import {
  isValidReferenceNumber,
  maskReferenceNumber,
  normalizeReferenceNumber,
  referenceNumberLast4,
} from "@/domain/connections/reference-number";
import { DEFAULT_METER_MULTIPLIER, type ConnectionRecord, type MeterRecord } from "@/domain/connections/types";
import { addDays, addMonths, firstOfMonth } from "@/domain/shared/time";
import { validateDeep } from "@/lib/validation";
import { BILL_FIELD_PAYLOAD_KEYS, billFilterSchema, billInputSchema, extractionInputSchema, type BillInput } from "@/lib/validation/bill-schemas";
import { err, ok, type Result } from "@/types/result";

import type { DocumentService } from "./document-service";

export interface BillListItem {
  id: string;
  connection: { id: string; nickname: string };
  billingMonth: string;
  dueDate: string | null;
  unitsBilled: string | null;
  amountPayablePaisa: number;
  entryMethod: BillRecord["entryMethod"];
  warningCount: number;
  hasDocument: boolean;
}

export interface BillView extends Omit<BillRecord, "userId" | "connectionId"> {
  connection: { id: string; nickname: string };
  tariffCategory: { id: string; name: string } | null;
  /** Multiplier of the meter used for the units check. */
  multiplier: string;
  warnings: BillWarning[];
  documents: { id: string; mimeType: string }[];
  extraction: Pick<OcrExtractionRecord, "engine" | "parserId" | "parserTestedOnRealSample" | "pageCount" | "fieldConfidence" | "referenceCheck"> | null;
}

export interface ReferenceCheckView {
  result: ReferenceCheckResult;
  /** The detected number, masked (last 4 only). Null when none was detected. */
  detectedMasked: string | null;
  connectionMasked: string;
}

export interface BillServiceDependencies {
  repos: Pick<Repositories, "bills" | "connections" | "meters" | "documents" | "tariffCategories">;
  protector: { fingerprintWith(raw: string, keyVersion: string): string | null };
  documents: Pick<DocumentService, "removeFiles">;
  newId?: () => string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const NOT_FOUND = "Bill not found.";

function registersFrom(input: BillInput["registers"]): BillRegisterReading[] {
  return (["total", "peak", "off_peak"] as const)
    .map((register) => ({ register, ...(input[register] ?? { previousReading: null, currentReading: null }) }))
    .filter((r) => r.previousReading !== null || r.currentReading !== null);
}

/** Comparable value of each tracked field, to detect what the user changed. */
type BillFields = Pick<
  BillRecord,
  | "billingMonth"
  | "issueDate"
  | "readingDate"
  | "dueDate"
  | "unitsBilled"
  | "amountPayablePaisa"
  | "amountAfterDueDatePaisa"
  | "tariffCategoryId"
  | "registers"
  | "lineItems"
>;

function fieldValues(b: BillFields) {
  return {
    billingMonth: b.billingMonth,
    issueDate: b.issueDate,
    readingDate: b.readingDate,
    dueDate: b.dueDate,
    unitsBilled: b.unitsBilled,
    amountPayable: b.amountPayablePaisa,
    amountAfterDueDate: b.amountAfterDueDatePaisa,
    tariffCategoryId: b.tariffCategoryId,
    registers: JSON.stringify(b.registers),
    lineItems: JSON.stringify(b.lineItems.map(({ type, label, amountPaisa }) => [type, label, amountPaisa])),
  } satisfies Record<BillTrackedField, unknown>;
}

/** The meter in place on the bill's reading date (or at the end of the billing month). */
function meterForBill(meters: MeterRecord[], bill: Pick<BillRecord, "readingDate" | "billingMonth">): MeterRecord | undefined {
  const day = bill.readingDate ?? addDays(firstOfMonth(addMonths(bill.billingMonth, 1)), -1);
  return (
    meters.find((m) => (!m.installedAt || m.installedAt <= day) && (!m.removedAt || day <= m.removedAt)) ??
    meters.find((m) => m.removedAt === null)
  );
}

export function createBillService(deps: BillServiceDependencies) {
  const { repos, protector } = deps;
  const newId = deps.newId ?? (() => crypto.randomUUID());

  function warningsFor(bill: BillFields, multiplier: string) {
    return reconcileBill({
      registers: bill.registers,
      unitsBilled: bill.unitsBilled,
      multiplier,
      amountPayablePaisa: bill.amountPayablePaisa,
      amountAfterDueDatePaisa: bill.amountAfterDueDatePaisa,
      lineItems: bill.lineItems,
      issueDate: bill.issueDate,
      dueDate: bill.dueDate,
    });
  }

  function compareReference(connection: ConnectionRecord, detected: string | null | undefined): ReferenceCheckView {
    const connectionMasked = maskReferenceNumber(connection.referenceNumber.last4);
    const normalized = detected ? normalizeReferenceNumber(detected) : "";
    if (!normalized || !isValidReferenceNumber(normalized)) {
      return { result: "not_detected", detectedMasked: null, connectionMasked };
    }
    const fingerprint = protector.fingerprintWith(normalized, connection.referenceNumber.fingerprintKeyVersion);
    return {
      result: fingerprint !== null && fingerprint === connection.referenceNumber.fingerprint ? "match" : "mismatch",
      detectedMasked: maskReferenceNumber(referenceNumberLast4(normalized)),
      connectionMasked,
    };
  }

  function toRecordFields(input: BillInput) {
    const lineItems: BillLineItem[] = input.lineItems.map((li) => ({ id: newId(), ...li }));
    return {
      billingMonth: input.billingMonth,
      issueDate: input.issueDate,
      readingDate: input.readingDate,
      dueDate: input.dueDate,
      unitsBilled: input.unitsBilled,
      mdiKw: input.mdiKw,
      amountPayablePaisa: input.amountPayablePaisa,
      amountAfterDueDatePaisa: input.amountAfterDueDatePaisa,
      tariffCategoryId: input.tariffCategoryId,
      readingEstimated: input.readingEstimated,
      registers: registersFrom(input.registers),
      lineItems,
    };
  }

  /**
   * extracted = read and saved unchanged; corrected = read, then changed (or the
   * value as read is not valid); manual = not read. Each value as read is put
   * into the final payload in place of the saved one and validated the same
   * way, so formatting differences (commas, spaces) do not count as changes.
   */
  function provenanceOnCreate(
    raw: Record<string, unknown>,
    saved: BillFields,
    readValues: unknown,
  ): Partial<Record<BillTrackedField, BillFieldSource>> {
    const read = typeof readValues === "object" && readValues !== null && !Array.isArray(readValues) ? (readValues as Record<string, unknown>) : {};
    const after = fieldValues(saved);
    const sources: Partial<Record<BillTrackedField, BillFieldSource>> = {};
    for (const field of BILL_TRACKED_FIELDS) {
      const key = BILL_FIELD_PAYLOAD_KEYS[field];
      if (key === null || !Object.hasOwn(read, key)) {
        sources[field] = "manual";
        continue;
      }
      const candidate = billInputSchema.safeParse({ ...raw, [key]: read[key] });
      sources[field] = candidate.success && fieldValues(toRecordFields(candidate.data))[field] === after[field] ? "extracted" : "corrected";
    }
    return sources;
  }

  async function checkTariff(id: string | null): Promise<Result<true>> {
    if (id === null) return ok(true);
    const category = await repos.tariffCategories.getById(id);
    return category ? ok(true) : err("VALIDATION", "Please correct the highlighted fields.", { tariffCategoryId: ["Select a tariff category from the list."] });
  }

  return {
    async list(userId: string, rawFilter: unknown = {}): Promise<BillListItem[]> {
      const filter = billFilterSchema.parse(rawFilter ?? {});
      const [bills, connections, documents] = await Promise.all([
        repos.bills.list(userId, { connectionId: filter.connectionId, fromMonth: filter.from, toMonth: filter.to }),
        repos.connections.listByUser(userId),
        repos.documents.list(userId, {}),
      ]);
      const nickname = new Map(connections.map((c) => [c.id, c.nickname]));
      const allMeters = await Promise.all(connections.map((c) => repos.meters.listByConnection(userId, c.id)));
      const metersByConnection = new Map(connections.map((c, i) => [c.id, allMeters[i]]));
      return bills.map((b) => {
        const meter = meterForBill(metersByConnection.get(b.connectionId) ?? [], b);
        return {
          id: b.id,
          connection: { id: b.connectionId, nickname: nickname.get(b.connectionId) ?? "Connection" },
          billingMonth: b.billingMonth,
          dueDate: b.dueDate,
          unitsBilled: b.unitsBilled,
          amountPayablePaisa: b.amountPayablePaisa,
          entryMethod: b.entryMethod,
          warningCount: warningsFor(b, meter?.multiplier ?? DEFAULT_METER_MULTIPLIER).length,
          hasDocument: documents.some((d) => d.billId === b.id),
        };
      });
    },

    async get(userId: string, id: string): Promise<Result<BillView>> {
      if (!UUID.test(id)) return err("NOT_FOUND", NOT_FOUND);
      const bill = await repos.bills.getById(userId, id);
      if (!bill.ok) return bill;
      const b = bill.value;
      const [connection, meters, documents, extraction, category] = await Promise.all([
        repos.connections.getById(userId, b.connectionId),
        repos.meters.listByConnection(userId, b.connectionId),
        repos.documents.list(userId, { billId: b.id }),
        repos.bills.getExtraction(userId, b.id),
        b.tariffCategoryId ? repos.tariffCategories.getById(b.tariffCategoryId) : Promise.resolve(null),
      ]);
      const multiplier = meterForBill(meters, b)?.multiplier ?? DEFAULT_METER_MULTIPLIER;
      const { userId: _owner, connectionId, ...rest } = b;
      void _owner;
      return ok({
        ...rest,
        connection: { id: connectionId, nickname: connection.ok ? connection.value.nickname : "Connection" },
        tariffCategory: category ? { id: category.id, name: category.name } : null,
        multiplier,
        warnings: warningsFor(b, multiplier),
        documents: documents.map((d) => ({ id: d.id, mimeType: d.mimeType })),
        extraction: extraction
          ? {
              engine: extraction.engine,
              parserId: extraction.parserId,
              parserTestedOnRealSample: extraction.parserTestedOnRealSample,
              pageCount: extraction.pageCount,
              fieldConfidence: extraction.fieldConfidence,
              referenceCheck: extraction.referenceCheck,
            }
          : null,
      });
    },

    /** Warnings for a bill that is still being entered (review screen), using the connection's meter. */
    async preview(userId: string, raw: unknown): Promise<Result<BillWarning[]>> {
      const parsed = validateDeep(billInputSchema, raw);
      if (!parsed.ok) return parsed;
      const meters = await repos.meters.listByConnection(userId, parsed.value.connectionId);
      const fields = toRecordFields(parsed.value);
      return ok(warningsFor(fields, meterForBill(meters, fields)?.multiplier ?? DEFAULT_METER_MULTIPLIER));
    },

    /** Compares a reference number detected on a document with the connection's, by fingerprint. Nothing is stored. */
    async checkReference(userId: string, connectionId: string, detected: string | null): Promise<Result<ReferenceCheckView>> {
      if (!UUID.test(connectionId)) return err("NOT_FOUND", "Connection not found.");
      const connection = await repos.connections.getById(userId, connectionId);
      if (!connection.ok) return connection;
      return ok(compareReference(connection.value, typeof detected === "string" ? detected.slice(0, 64) : null));
    },

    /**
     * Creates a bill. For a bill from a document, `readValues` holds the values
     * exactly as they were read, in payload form (only the fields that were
     * read). Provenance is worked out here by comparing them with the saved
     * values; the browser never says what is "extracted".
     */
    async create(
      userId: string,
      raw: unknown,
      options: { extraction?: unknown; detectedReference?: string | null; readValues?: unknown } = {},
    ): Promise<Result<{ id: string; warnings: BillWarning[] }>> {
      const parsed = validateDeep(billInputSchema, raw);
      if (!parsed.ok) return parsed;
      const input = parsed.value;
      if (!UUID.test(input.connectionId)) return err("NOT_FOUND", "Connection not found.");
      const connection = await repos.connections.getById(userId, input.connectionId);
      if (!connection.ok) return connection;
      const tariff = await checkTariff(input.tariffCategoryId);
      if (!tariff.ok) return tariff;

      const fields = toRecordFields(input);
      const fromDocument = input.documentId !== null;
      let extraction = null;
      if (fromDocument && options.extraction !== undefined && options.extraction !== null) {
        const meta = extractionInputSchema.safeParse(options.extraction);
        if (meta.success) {
          extraction = {
            documentId: input.documentId,
            engine: meta.data.engine,
            parserId: meta.data.parserId,
            // Never trust the client on this: look the parser up.
            parserTestedOnRealSample: findLayout(meta.data.parserId)?.testedOnRealSample ?? false,
            pageCount: meta.data.pageCount,
            durationMs: meta.data.durationMs,
            fieldConfidence: meta.data.fieldConfidence as Record<string, number>,
            referenceCheck: compareReference(connection.value, options.detectedReference).result,
          };
        }
      }
      const fieldSources = fromDocument ? provenanceOnCreate(raw as Record<string, unknown>, fields, options.readValues) : {};

      const meters = await repos.meters.listByConnection(userId, input.connectionId);
      const created = await repos.bills.create(
        userId,
        {
          id: newId(),
          connectionId: input.connectionId,
          ...fields,
          entryMethod: fromDocument ? "document" : "manual",
          fieldSources,
        },
        { documentId: input.documentId, extraction },
      );
      if (!created.ok) return created;
      return ok({ id: created.value.id, warnings: warningsFor(fields, meterForBill(meters, fields)?.multiplier ?? DEFAULT_METER_MULTIPLIER) });
    },

    async update(userId: string, id: string, raw: unknown): Promise<Result<{ id: string; warnings: BillWarning[] }>> {
      if (!UUID.test(id)) return err("NOT_FOUND", NOT_FOUND);
      const current = await repos.bills.getById(userId, id);
      if (!current.ok) return current;
      const parsed = validateDeep(billInputSchema, raw);
      if (!parsed.ok) return parsed;
      if (parsed.value.connectionId !== current.value.connectionId) {
        return err("VALIDATION", "A bill cannot be moved to another connection. Delete it and add it to the right connection.");
      }
      const tariff = await checkTariff(parsed.value.tariffCategoryId);
      if (!tariff.ok) return tariff;
      const fields = toRecordFields(parsed.value);
      // Keep line item ids stable when unchanged in position (helps diffs; ids are not shown).
      fields.lineItems = fields.lineItems.map((li, i) => {
        const before = current.value.lineItems[i];
        return before && before.type === li.type && before.label === li.label && before.amountPaisa === li.amountPaisa ? before : li;
      });

      // Provenance is decided here, not by the browser: a changed extracted value becomes "corrected".
      const before = fieldValues(current.value);
      const after = fieldValues({ ...fields });
      const fieldSources = { ...current.value.fieldSources };
      if (current.value.entryMethod === "document") {
        for (const field of BILL_TRACKED_FIELDS) {
          if (before[field] !== after[field]) {
            fieldSources[field] = fieldSources[field] === "extracted" || fieldSources[field] === "corrected" ? "corrected" : "manual";
          }
        }
      }
      const updated = await repos.bills.update(userId, id, { ...fields, fieldSources });
      if (!updated.ok) return updated;
      const meters = await repos.meters.listByConnection(userId, updated.value.connectionId);
      return ok({ id, warnings: warningsFor(fields, meterForBill(meters, fields)?.multiplier ?? DEFAULT_METER_MULTIPLIER) });
    },

    async remove(userId: string, id: string): Promise<Result<{ id: string }>> {
      if (!UUID.test(id)) return err("NOT_FOUND", NOT_FOUND);
      const removed = await repos.bills.delete(userId, id);
      if (!removed.ok) return removed;
      await deps.documents.removeFiles(removed.value.documents);
      return ok({ id });
    },
  };
}

export type BillService = ReturnType<typeof createBillService>;
