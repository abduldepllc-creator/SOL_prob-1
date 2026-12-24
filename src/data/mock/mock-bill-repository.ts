import { TARIFF_CATEGORIES } from "@/data/reference/tariff-categories";
import type { BillRepository } from "@/data/repositories";
import type { BillRecord, NewBillRecord } from "@/domain/bills/types";
import { err, ok, type Result } from "@/types/result";

import type { MockContext } from "./mock-context";
import type { MockDatabaseState } from "./mock-database";
import { clearNextReadingDateForBill } from "./mock-next-reading-repository";

const BILL_NOT_FOUND = "Bill not found.";
export const DUPLICATE_BILL_MONTH = "A bill for this connection and billing month already exists.";

function checkTariff(id: string | null): Result<true> {
  if (id !== null && !TARIFF_CATEGORIES.some((c) => c.id === id)) {
    return err("VALIDATION", "Unknown tariff category.", { tariffCategoryId: ["Select a tariff category from the list."] });
  }
  return ok(true);
}

function duplicateMonth(s: MockDatabaseState, connectionId: string, month: string, exceptId?: string): Result<never> | null {
  if (s.bills.some((b) => b.connectionId === connectionId && b.billingMonth === month && b.id !== exceptId)) {
    return err("CONFLICT", DUPLICATE_BILL_MONTH, { billingMonth: [DUPLICATE_BILL_MONTH] });
  }
  return null;
}

/** Bills saved before migration 0021 have no estimated-reading answer: "not answered". */
const normalized = (b: BillRecord): BillRecord => ({ ...b, readingEstimated: b.readingEstimated ?? null });

const byMonthDesc = (a: BillRecord, b: BillRecord) =>
  b.billingMonth.localeCompare(a.billingMonth) || a.createdAt.localeCompare(b.createdAt);

export function createMockBillRepository(ctx: MockContext): BillRepository {
  const { db, write, now, newId } = ctx;

  return {
    async list(userId, filter = {}) {
      return db.read((s) =>
        s.bills
          .filter(
            (b) =>
              b.userId === userId &&
              (!filter.connectionId || b.connectionId === filter.connectionId) &&
              (!filter.fromMonth || b.billingMonth >= filter.fromMonth) &&
              (!filter.toMonth || b.billingMonth <= filter.toMonth),
          )
          .sort(byMonthDesc)
          .map(normalized),
      );
    },
    async getById(userId, id) {
      const bill = await db.read((s) => s.bills.find((b) => b.id === id && b.userId === userId));
      return bill ? ok(normalized(bill)) : err("NOT_FOUND", BILL_NOT_FOUND);
    },
    async create(userId, data: NewBillRecord, options = {}) {
      const tariff = checkTariff(data.tariffCategoryId);
      if (!tariff.ok) return tariff;
      return write((s) => {
        if (!s.connections.some((c) => c.id === data.connectionId && c.userId === userId)) {
          return err("NOT_FOUND", "Connection not found.");
        }
        if (s.bills.some((b) => b.id === data.id)) return err("CONFLICT", "Bill id already exists.");
        const duplicate = duplicateMonth(s, data.connectionId, data.billingMonth);
        if (duplicate) return duplicate;
        const timestamp = now();
        const record: BillRecord = { ...structuredClone(data), userId, createdAt: timestamp, updatedAt: timestamp };
        s.bills.push(record);
        clearNextReadingDateForBill(s, record.connectionId, record.readingDate);

        let documentId: string | null = null;
        if (options.documentId) {
          const document = s.documents.find((d) => d.id === options.documentId && d.userId === userId);
          if (!document || document.connectionId !== data.connectionId || document.kind !== "bill") {
            return err("VALIDATION", "The bill document could not be attached. Please upload it again.");
          }
          if (document.billId || document.readingId) return err("CONFLICT", "This document is already attached to another record.");
          document.billId = record.id;
          documentId = document.id;
        }
        if (options.extraction) {
          s.ocrExtractions.push({
            ...structuredClone(options.extraction),
            documentId: documentId ?? options.extraction.documentId,
            id: newId(),
            userId,
            billId: record.id,
            createdAt: timestamp,
          });
        }
        return ok(record);
      });
    },
    async update(userId, id, patch) {
      const tariff = checkTariff(patch.tariffCategoryId);
      if (!tariff.ok) return tariff;
      return write((s) => {
        const bill = s.bills.find((b) => b.id === id && b.userId === userId);
        if (!bill) return err("NOT_FOUND", BILL_NOT_FOUND);
        const duplicate = duplicateMonth(s, bill.connectionId, patch.billingMonth, id);
        if (duplicate) return duplicate;
        // Identity, owner, connection and entry method never change.
        Object.assign(bill, structuredClone(patch), {
          id: bill.id,
          userId: bill.userId,
          connectionId: bill.connectionId,
          entryMethod: bill.entryMethod,
          createdAt: bill.createdAt,
          updatedAt: now(),
        });
        clearNextReadingDateForBill(s, bill.connectionId, bill.readingDate);
        return ok(bill);
      });
    },
    async delete(userId, id) {
      return write((s) => {
        const index = s.bills.findIndex((b) => b.id === id && b.userId === userId);
        if (index === -1) return err("NOT_FOUND", BILL_NOT_FOUND);
        s.bills.splice(index, 1);
        const documents = s.documents.filter((d) => d.billId === id);
        s.documents = s.documents.filter((d) => d.billId !== id);
        s.ocrExtractions = s.ocrExtractions.filter((o) => o.billId !== id);
        return ok({ id, documents });
      });
    },
    async getExtraction(userId, billId) {
      return db.read((s) => s.ocrExtractions.find((o) => o.billId === billId && o.userId === userId) ?? null);
    },
  };
}
