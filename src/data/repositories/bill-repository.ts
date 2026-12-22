import type { NewOcrExtraction, OcrExtractionRecord } from "@/domain/bills/extraction";
import type { BillRecord, BillRecordPatch, NewBillRecord } from "@/domain/bills/types";
import type { DocumentRecord } from "@/domain/files/types";
import type { MonthKey } from "@/domain/shared/time";
import type { Result } from "@/types/result";

export interface BillFilter {
  connectionId?: string;
  /** Inclusive billing-month range. */
  fromMonth?: MonthKey;
  toMonth?: MonthKey;
}

/**
 * Bills are user-owned; another user's bill is reported as NOT_FOUND. One bill
 * per connection and billing month (CONFLICT otherwise). Register readings and
 * line items are stored and replaced together with the bill.
 */
export interface BillRepository {
  list(userId: string, filter?: BillFilter): Promise<BillRecord[]>;
  getById(userId: string, id: string): Promise<Result<BillRecord>>;
  /** Creates the bill; optionally attaches an uploaded document and records OCR metadata — all or nothing. */
  create(
    userId: string,
    data: NewBillRecord,
    options?: { documentId?: string | null; extraction?: NewOcrExtraction | null },
  ): Promise<Result<BillRecord>>;
  update(userId: string, id: string, patch: BillRecordPatch): Promise<Result<BillRecord>>;
  /** Deletes the bill with its documents and OCR metadata; returns the removed documents so their files can be deleted. */
  delete(userId: string, id: string): Promise<Result<{ id: string; documents: DocumentRecord[] }>>;
  getExtraction(userId: string, billId: string): Promise<OcrExtractionRecord | null>;
}
