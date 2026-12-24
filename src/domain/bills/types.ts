import type { MeterRegisterKind } from "@/domain/connections/types";
import type { MonthKey } from "@/domain/shared/time";

/**
 * Electricity bills, entered manually or confirmed after reading a document.
 * Money is integer paisa; readings and units are exact decimal strings.
 * Readings printed on a bill are OFFICIAL bill readings and are kept with the
 * bill, separate from the user's own meter readings.
 */

export const BILL_LINE_ITEM_TYPES = [
  "energy",
  "fixed_charges",
  "fpa",
  "quarterly_adjustment",
  "taxes",
  "arrears",
  "credit",
  "other",
] as const;
export type BillLineItemType = (typeof BILL_LINE_ITEM_TYPES)[number];

export const BILL_FIELD_SOURCES = ["extracted", "corrected", "manual"] as const;
/** How a value got into the bill: read from the document, read then changed by the user, or typed. */
export type BillFieldSource = (typeof BILL_FIELD_SOURCES)[number];

/** Fields whose provenance is recorded. */
export const BILL_TRACKED_FIELDS = [
  "billingMonth",
  "issueDate",
  "readingDate",
  "dueDate",
  "unitsBilled",
  "amountPayable",
  "amountAfterDueDate",
  "tariffCategoryId",
  "registers",
  "lineItems",
] as const;
export type BillTrackedField = (typeof BILL_TRACKED_FIELDS)[number];

export const BILL_ENTRY_METHODS = ["manual", "document"] as const;
export type BillEntryMethod = (typeof BILL_ENTRY_METHODS)[number];

export interface BillRegisterReading {
  register: MeterRegisterKind;
  /** numeric(12,2) strings; null when not printed / not entered. */
  previousReading: string | null;
  currentReading: string | null;
}

export interface BillLineItem {
  id: string;
  type: BillLineItemType;
  label: string;
  /** Signed paisa: credits and adjustments in the customer's favour are negative. */
  amountPaisa: number;
}

/** Persistence shape — mirrors public.bills (+ registers and line items). */
export interface BillRecord {
  id: string;
  userId: string;
  connectionId: string;
  billingMonth: MonthKey;
  issueDate: string | null;
  readingDate: string | null;
  dueDate: string | null;
  /** numeric(12,2) string, or null when not entered. */
  unitsBilled: string | null;
  /** Maximum demand indicator (kW) printed on a time-of-use bill; null when not given. Not read by OCR. */
  mdiKw: string | null;
  amountPayablePaisa: number;
  amountAfterDueDatePaisa: number | null;
  tariffCategoryId: string | null;
  /**
   * The user's answer from the bill: true = the bill says the reading was
   * estimated, false = read from the meter, null = not answered. Never decided
   * by the app (migration 0021).
   */
  readingEstimated: boolean | null;
  entryMethod: BillEntryMethod;
  fieldSources: Partial<Record<BillTrackedField, BillFieldSource>>;
  registers: BillRegisterReading[];
  lineItems: BillLineItem[];
  createdAt: string;
  updatedAt: string;
}

export type NewBillRecord = Omit<BillRecord, "userId" | "createdAt" | "updatedAt">;
export type BillRecordPatch = Omit<NewBillRecord, "id" | "connectionId" | "entryMethod">;
