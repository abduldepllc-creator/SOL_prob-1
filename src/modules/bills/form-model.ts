import type { BillExtraction, ExtractedField } from "@/domain/bills/ocr/types";
import { BILL_TRACKED_FIELDS, type BillFieldSource, type BillLineItemType, type BillTrackedField } from "@/domain/bills/types";
import type { MeterRegisterKind } from "@/domain/connections/types";
import { formatDecimal } from "@/domain/shared/decimal";
import { paisaToInput } from "@/lib/utils/money";

/**
 * The bill form's values (all strings, as typed) and conversions to and from
 * extraction results, saved bills, and the payload the server validates.
 */

export const BILL_REGISTERS = ["total", "peak", "off_peak"] as const satisfies readonly MeterRegisterKind[];
export type BillRegister = (typeof BILL_REGISTERS)[number];

export interface LineItemValues {
  /** Client-only key for React lists. */
  key: string;
  type: BillLineItemType | "";
  label: string;
  amount: string;
}

export interface BillFormValues {
  connectionId: string;
  billingMonth: string;
  issueDate: string;
  readingDate: string;
  dueDate: string;
  unitsBilled: string;
  amountPayable: string;
  amountAfterDueDate: string;
  tariffCategoryId: string;
  registers: Record<BillRegister, { previous: string; current: string }>;
  lineItems: LineItemValues[];
}

let keyCounter = 0;
export function newLineItemKey() {
  keyCounter += 1;
  return `li-${keyCounter}-${Math.random().toString(36).slice(2, 8)}`;
}

const emptyRegisters = (): BillFormValues["registers"] => ({
  total: { previous: "", current: "" },
  peak: { previous: "", current: "" },
  off_peak: { previous: "", current: "" },
});

export function emptyBillValues(connectionId = "", tariffCategoryId = ""): BillFormValues {
  return {
    connectionId,
    billingMonth: "",
    issueDate: "",
    readingDate: "",
    dueDate: "",
    unitsBilled: "",
    amountPayable: "",
    amountAfterDueDate: "",
    tariffCategoryId,
    registers: emptyRegisters(),
    lineItems: [],
  };
}

/** Registers shown for a metering mode: TOU bills print peak and off-peak. */
export function billRegistersFor(meterRegisters: readonly MeterRegisterKind[] | undefined): BillRegister[] {
  const tou = meterRegisters?.includes("peak");
  return tou ? ["peak", "off_peak"] : ["total"];
}

export type ReviewStatus = "found" | "uncertain" | "missing";

export interface ReviewState {
  values: BillFormValues;
  /** The values as read from the document, to work out extracted / corrected / manual on save. */
  extracted: Partial<Record<BillTrackedField, string>>;
  status: Partial<Record<BillTrackedField, ReviewStatus>>;
  confidence: Partial<Record<BillTrackedField, number>>;
}

function str(field: ExtractedField<string>) {
  return field.value ?? "";
}

/** Builds the review screen's starting values from what the parser found. */
export function reviewFromExtraction(extraction: BillExtraction, base: BillFormValues): ReviewState {
  const values: BillFormValues = {
    ...base,
    billingMonth: str(extraction.billingMonth) || base.billingMonth,
    issueDate: str(extraction.issueDate),
    readingDate: str(extraction.readingDate),
    dueDate: str(extraction.dueDate),
    unitsBilled: extraction.unitsBilled.value ? formatDecimal(extraction.unitsBilled.value) : "",
    amountPayable: paisaToInput(extraction.amountPayablePaisa.value),
    amountAfterDueDate: paisaToInput(extraction.amountAfterDueDatePaisa.value),
    registers: emptyRegisters(),
    lineItems: extraction.lineItems.map((li) => ({ key: newLineItemKey(), type: li.type, label: li.label, amount: paisaToInput(li.amountPaisa) })),
  };
  const registerFields: ExtractedField<string>[] = [];
  for (const r of extraction.registers) {
    if (!(BILL_REGISTERS as readonly string[]).includes(r.register)) continue;
    const reg = r.register as BillRegister;
    values.registers[reg] = {
      previous: r.previousReading.value ? formatDecimal(r.previousReading.value) : "",
      current: r.currentReading.value ? formatDecimal(r.currentReading.value) : "",
    };
    registerFields.push(r.previousReading, r.currentReading);
  }

  const scalar: Partial<Record<BillTrackedField, ExtractedField<unknown>>> = {
    billingMonth: extraction.billingMonth,
    issueDate: extraction.issueDate,
    readingDate: extraction.readingDate,
    dueDate: extraction.dueDate,
    unitsBilled: extraction.unitsBilled,
    amountPayable: extraction.amountPayablePaisa,
    amountAfterDueDate: extraction.amountAfterDueDatePaisa,
  };
  const status: ReviewState["status"] = {};
  const confidence: ReviewState["confidence"] = {};
  for (const [field, f] of Object.entries(scalar) as [BillTrackedField, ExtractedField<unknown>][]) {
    status[field] = f.status;
    if (f.status !== "missing") confidence[field] = round2(f.confidence);
  }
  // Registers and line items are reviewed as a group.
  const found = registerFields.filter((f) => f.status !== "missing");
  status.registers = found.length === 0 ? "missing" : found.some((f) => f.status === "uncertain") ? "uncertain" : "found";
  if (found.length) confidence.registers = round2(Math.min(...found.map((f) => f.confidence)));
  status.lineItems = extraction.lineItems.length === 0 ? "missing" : extraction.lineItems.some((li) => li.confidence < 0.75) ? "uncertain" : "found";
  if (extraction.lineItems.length) confidence.lineItems = round2(Math.min(...extraction.lineItems.map((li) => li.confidence)));
  // The tariff category is chosen by the user (prefilled from the connection), never read.
  status.tariffCategoryId = "missing";

  const extracted: ReviewState["extracted"] = {};
  const snapshot = trackedSnapshot(values);
  for (const field of BILL_TRACKED_FIELDS) {
    if (status[field] && status[field] !== "missing") extracted[field] = snapshot[field];
  }
  return { values, extracted, status, confidence };
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/** A comparable string per tracked field. */
export function trackedSnapshot(v: BillFormValues): Record<BillTrackedField, string> {
  const norm = (s: string) => s.replace(/,/g, "").trim();
  return {
    billingMonth: v.billingMonth,
    issueDate: v.issueDate,
    readingDate: v.readingDate,
    dueDate: v.dueDate,
    unitsBilled: norm(v.unitsBilled),
    amountPayable: norm(v.amountPayable),
    amountAfterDueDate: norm(v.amountAfterDueDate),
    tariffCategoryId: v.tariffCategoryId,
    registers: JSON.stringify(BILL_REGISTERS.map((r) => [norm(v.registers[r].previous), norm(v.registers[r].current)])),
    lineItems: JSON.stringify(v.lineItems.map((li) => [li.type, li.label.trim(), norm(li.amount)])),
  };
}

/** extracted = read and kept; corrected = read then changed; manual = typed by the user. */
export function fieldSourcesFor(values: BillFormValues, extracted: ReviewState["extracted"]): Record<BillTrackedField, BillFieldSource> {
  const now = trackedSnapshot(values);
  return Object.fromEntries(
    BILL_TRACKED_FIELDS.map((f) => [f, extracted[f] === undefined ? "manual" : extracted[f] === now[f] ? "extracted" : "corrected"]),
  ) as Record<BillTrackedField, BillFieldSource>;
}

/** The object the bill service validates (billInputSchema). Amount fields carry rupee strings. */
export function toBillPayload(
  v: BillFormValues,
  shownRegisters: readonly BillRegister[],
  extra: { documentId?: string | null; fieldSources?: Partial<Record<BillTrackedField, BillFieldSource>> } = {},
) {
  return {
    connectionId: v.connectionId,
    billingMonth: v.billingMonth,
    issueDate: v.issueDate,
    readingDate: v.readingDate,
    dueDate: v.dueDate,
    unitsBilled: v.unitsBilled,
    amountPayablePaisa: v.amountPayable,
    amountAfterDueDatePaisa: v.amountAfterDueDate,
    tariffCategoryId: v.tariffCategoryId,
    registers: Object.fromEntries(
      shownRegisters.map((r) => [r, { previousReading: v.registers[r].previous, currentReading: v.registers[r].current }]),
    ),
    lineItems: v.lineItems.map((li) => ({ type: li.type, label: li.label, amountPaisa: li.amount })),
    fieldSources: extra.fieldSources ?? {},
    documentId: extra.documentId ?? "",
  };
}

/** Form values for editing a saved bill. */
export function valuesFromBill(bill: {
  connection: { id: string };
  billingMonth: string;
  issueDate: string | null;
  readingDate: string | null;
  dueDate: string | null;
  unitsBilled: string | null;
  amountPayablePaisa: number;
  amountAfterDueDatePaisa: number | null;
  tariffCategoryId: string | null;
  registers: { register: MeterRegisterKind; previousReading: string | null; currentReading: string | null }[];
  lineItems: { type: BillLineItemType; label: string; amountPaisa: number }[];
}): BillFormValues {
  const registers = emptyRegisters();
  for (const r of bill.registers) {
    if ((BILL_REGISTERS as readonly string[]).includes(r.register)) {
      registers[r.register as BillRegister] = {
        previous: r.previousReading ? formatDecimal(r.previousReading) : "",
        current: r.currentReading ? formatDecimal(r.currentReading) : "",
      };
    }
  }
  return {
    connectionId: bill.connection.id,
    billingMonth: bill.billingMonth,
    issueDate: bill.issueDate ?? "",
    readingDate: bill.readingDate ?? "",
    dueDate: bill.dueDate ?? "",
    unitsBilled: bill.unitsBilled ? formatDecimal(bill.unitsBilled) : "",
    amountPayable: paisaToInput(bill.amountPayablePaisa),
    amountAfterDueDate: paisaToInput(bill.amountAfterDueDatePaisa),
    tariffCategoryId: bill.tariffCategoryId ?? "",
    registers,
    lineItems: bill.lineItems.map((li) => ({ key: newLineItemKey(), type: li.type, label: li.label, amount: paisaToInput(li.amountPaisa) })),
  };
}
