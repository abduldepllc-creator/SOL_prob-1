import { z } from "zod";

import { BILL_FIELD_SOURCES, BILL_LINE_ITEM_TYPES, BILL_TRACKED_FIELDS } from "@/domain/bills/types";
import { OCR_ENGINES } from "@/domain/bills/extraction";
import { METER_REGISTER_KINDS } from "@/domain/connections/types";
import { READING_VALUE_SPEC } from "@/domain/readings/types";
import { parseDecimal } from "@/domain/shared/decimal";
import { parseRupeesToPaisa } from "@/domain/shared/money";
import { isDateKey, isMonthKey } from "@/domain/shared/time";

const MAX_ABS_PAISA = 99_999_999_999;

const optionalDate = (label: string) =>
  z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) return null;
      if (!isDateKey(value)) {
        ctx.addIssue({ code: "custom", message: `Enter a valid ${label}.` });
        return z.NEVER;
      }
      return value;
    });

const optionalReading = z
  .string()
  .trim()
  .optional()
  .transform((value, ctx) => {
    if (!value) return null;
    const parsed = parseDecimal(value.replace(/,/g, ""), READING_VALUE_SPEC);
    if (parsed === null) {
      ctx.addIssue({ code: "custom", message: "Enter the reading as printed, e.g. 12345 (up to 2 decimals)." });
      return z.NEVER;
    }
    return parsed;
  });

const rupees = (message: string, { allowNegative = false } = {}) =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      const paisa = parseRupeesToPaisa(value);
      if (paisa === null || Math.abs(paisa) > MAX_ABS_PAISA || (!allowNegative && paisa < 0)) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return paisa as number;
    });

export const billLineItemSchema = z.object({
  type: z.enum(BILL_LINE_ITEM_TYPES, "Choose a charge type."),
  label: z.string().trim().min(1, "Describe the charge.").max(80, "Keep the description under 80 characters."),
  amountPaisa: rupees("Enter the amount in rupees, e.g. 1,250 or -300 for a credit.", { allowNegative: true }),
});

export const billInputSchema = z.object({
  connectionId: z.uuid("Select a connection."),
  billingMonth: z
    .string()
    .trim()
    .refine((v) => isMonthKey(v), "Choose the billing month."),
  issueDate: optionalDate("issue date"),
  readingDate: optionalDate("reading date"),
  dueDate: optionalDate("due date"),
  unitsBilled: optionalReading,
  amountPayablePaisa: rupees("Enter the amount payable within the due date, e.g. 16,421.50."),
  amountAfterDueDatePaisa: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(rupees("Enter the amount payable after the due date.").optional())
    .transform((v) => v ?? null),
  tariffCategoryId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(z.uuid("Select a tariff category.").nullable()),
  registers: z.partialRecord(
    z.enum(METER_REGISTER_KINDS),
    z.object({ previousReading: optionalReading, currentReading: optionalReading }),
  ),
  lineItems: z.array(billLineItemSchema).max(40, "A bill can have at most 40 charges."),
  fieldSources: z.partialRecord(z.enum(BILL_TRACKED_FIELDS), z.enum(BILL_FIELD_SOURCES)).default({}),
  documentId: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(z.uuid().nullable()),
});
export type BillInput = z.output<typeof billInputSchema>;

/**
 * Metadata about reading the document, sent by the browser. Numbers and fixed
 * identifiers only: it can never carry OCR text. The detected reference number
 * is sent separately, used for a fingerprint comparison and then dropped.
 */
export const extractionInputSchema = z
  .object({
    engine: z.enum(OCR_ENGINES),
    parserId: z.string().regex(/^[a-z0-9-]{1,32}$/),
    pageCount: z.number().int().min(1).max(50),
    durationMs: z.number().int().min(0).max(3_600_000).nullable(),
    fieldConfidence: z.partialRecord(z.enum(BILL_TRACKED_FIELDS), z.number().min(0).max(1)),
  })
  .strict();
export type ExtractionInput = z.output<typeof extractionInputSchema>;

export const billFilterSchema = z.object({
  connectionId: z.uuid().optional().catch(undefined),
  from: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => (v && isMonthKey(v) ? v : undefined)),
  to: z
    .string()
    .optional()
    .catch(undefined)
    .transform((v) => (v && isMonthKey(v) ? v : undefined)),
});
