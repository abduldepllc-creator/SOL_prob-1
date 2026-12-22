import type { MeterRegisterKind } from "@/domain/connections/types";

import type { BillLineItemType } from "../types";

/** One line of text from OCR (confidence 0–100) or a PDF text layer (confidence null = exact text). */
export interface TextLine {
  text: string;
  confidence: number | null;
}

export type ExtractedStatus = "found" | "uncertain" | "missing";

export interface ExtractedField<T> {
  value: T | null;
  /** 0–1. */
  confidence: number;
  status: ExtractedStatus;
}

export interface ExtractedRegister {
  register: MeterRegisterKind;
  previousReading: ExtractedField<string>;
  currentReading: ExtractedField<string>;
}

export interface ExtractedLineItem {
  type: BillLineItemType;
  label: string;
  amountPaisa: number;
  confidence: number;
}

/**
 * Parser output. It lives only in the browser's memory during review.
 * `referenceNumber` is sensitive: it is sent once to the server for a
 * fingerprint comparison, shown masked, and never stored or logged.
 */
export interface BillExtraction {
  parserId: string;
  /** False for every parser until verified against real bills of that layout. */
  testedOnRealSample: boolean;
  referenceNumber: ExtractedField<string>;
  billingMonth: ExtractedField<string>;
  issueDate: ExtractedField<string>;
  readingDate: ExtractedField<string>;
  dueDate: ExtractedField<string>;
  unitsBilled: ExtractedField<string>;
  amountPayablePaisa: ExtractedField<number>;
  amountAfterDueDatePaisa: ExtractedField<number>;
  registers: ExtractedRegister[];
  lineItems: ExtractedLineItem[];
}

export type ScalarField =
  | "referenceNumber"
  | "billingMonth"
  | "issueDate"
  | "readingDate"
  | "dueDate"
  | "unitsBilled"
  | "amountPayable"
  | "amountAfterDueDate"
  | "previousReading"
  | "currentReading";

export interface BillLayoutConfig {
  id: string;
  /** Provider code from reference data, or null for the generic fallback. */
  providerCode: string | null;
  displayName: string;
  /** Keywords (uppercase) whose presence suggests this layout. */
  detect: string[];
  /** Extra label aliases (uppercase), tried before the generic ones. */
  aliases: Partial<Record<ScalarField, string[]>>;
  lineItemAliases?: Partial<Record<BillLineItemType, string[]>>;
  /**
   * Must stay false until the layout has been checked against a real bill.
   * The UI tells the user that every field needs checking.
   */
  testedOnRealSample: boolean;
}
