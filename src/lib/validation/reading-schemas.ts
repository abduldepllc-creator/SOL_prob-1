import { z } from "zod";

import { METER_REGISTER_KINDS, METERING_MODES } from "@/domain/connections/types";
import { DIAL_DIGITS_MAX, DIAL_DIGITS_MIN, READING_VALUE_SPEC } from "@/domain/readings/types";
import { METER_MULTIPLIER_SPEC, isPositiveDecimal, parseDecimal } from "@/domain/shared/decimal";
import { isDateKey, zonedLocalToInstant } from "@/domain/shared/time";

const optionalId = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null))
  .pipe(z.uuid().nullable());

/** "YYYY-MM-DDTHH:mm" in Pakistan time -> ISO instant. */
export const localDateTime = (message = "Enter the date and time of the reading.") =>
  z
    .string()
    .trim()
    .transform((value, ctx) => {
      const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) ? zonedLocalToInstant(value) : null;
      if (instant === null) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return new Date(instant).toISOString();
    });

const readingValue = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const parsed = parseDecimal(value.replace(/,/g, ""), READING_VALUE_SPEC);
    if (parsed === null) {
      ctx.addIssue({ code: "custom", message: "Enter the number shown on the meter, e.g. 12345 or 12345.6 (up to 2 decimals)." });
      return z.NEVER;
    }
    return parsed;
  });

export const registerValueSchema = z
  .object({
    value: readingValue,
    rolledOver: z.boolean().default(false),
    dialDigits: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v ? Number(v) : null))
      .pipe(z.number().int().min(DIAL_DIGITS_MIN).max(DIAL_DIGITS_MAX).nullable()),
  })
  .superRefine((v, ctx) => {
    if (v.rolledOver && v.dialDigits === null) {
      ctx.addIssue({ code: "custom", path: ["dialDigits"], message: `Enter how many digits the dial has (${DIAL_DIGITS_MIN}–${DIAL_DIGITS_MAX}).` });
    }
  })
  .transform((v) => ({ ...v, dialDigits: v.rolledOver ? v.dialDigits : null }));

export const readingInputSchema = z.object({
  connectionId: z.uuid("Select a connection."),
  meterId: optionalId,
  readAt: localDateTime(),
  values: z.partialRecord(z.enum(METER_REGISTER_KINDS), registerValueSchema),
  notes: z
    .string()
    .trim()
    .max(500, "Keep notes under 500 characters.")
    .optional()
    .transform((v) => (v ? v : null)),
  photoDocumentId: optionalId,
  /** The user chose to keep a lower-than-previous value for later review. */
  saveAsUnconfirmed: z.boolean().default(false),
});
export type ReadingInput = z.output<typeof readingInputSchema>;

export const correctionInputSchema = readingInputSchema.extend({
  supersedesId: z.uuid(),
  correctionReason: z
    .string()
    .trim()
    .min(3, "Say briefly what was wrong, e.g. \"typed an extra digit\".")
    .max(300, "Keep the reason under 300 characters."),
});
export type CorrectionInput = z.output<typeof correctionInputSchema>;

const dateKey = z
  .string()
  .trim()
  .refine((v) => isDateKey(v), "Enter a valid date.");

export const replacementInputSchema = z.object({
  connectionId: z.uuid(),
  oldMeterId: z.uuid(),
  replacedOn: dateKey,
  closingReadAt: localDateTime("Enter when the old meter was last read."),
  closingValues: z.partialRecord(z.enum(METER_REGISTER_KINDS), registerValueSchema),
  serialNumber: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(z.string().regex(/^[A-Za-z0-9][A-Za-z0-9 /-]{0,39}$/, "Use letters, digits, spaces, / or - only.").nullable()),
  meteringMode: z.enum(METERING_MODES, "Select the new meter's metering mode."),
  multiplier: z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      const parsed = parseDecimal(value || "1", METER_MULTIPLIER_SPEC);
      if (!parsed || !isPositiveDecimal(parsed, METER_MULTIPLIER_SPEC.scale)) {
        ctx.addIssue({ code: "custom", message: "Enter a positive multiplier, e.g. 1." });
        return z.NEVER;
      }
      return parsed;
    }),
  openingReadAt: localDateTime("Enter when the new meter was first read."),
  openingValues: z.partialRecord(z.enum(METER_REGISTER_KINDS), z.object({ value: readingValue })),
  notes: z
    .string()
    .trim()
    .max(500)
    .optional()
    .transform((v) => (v ? v : null)),
});
export type ReplacementInput = z.output<typeof replacementInputSchema>;

export const meterSettingCorrectionSchema = z.discriminatedUnion("setting", [
  z.object({
    setting: z.literal("metering_mode"),
    connectionId: z.uuid(),
    meterId: z.uuid(),
    newValue: z.enum(METERING_MODES, "Select the correct metering mode."),
    reason: z.string().trim().min(3, "Explain what was entered wrongly.").max(300),
    confirmed: z.literal(true, "Please confirm that past usage will be recalculated."),
  }),
  z.object({
    setting: z.literal("multiplier"),
    connectionId: z.uuid(),
    meterId: z.uuid(),
    newValue: z
      .string()
      .trim()
      .transform((value, ctx) => {
        const parsed = parseDecimal(value, METER_MULTIPLIER_SPEC);
        if (!parsed || !isPositiveDecimal(parsed, METER_MULTIPLIER_SPEC.scale)) {
          ctx.addIssue({ code: "custom", message: "Enter a positive multiplier, e.g. 1 or 40." });
          return z.NEVER;
        }
        return parsed;
      }),
    reason: z.string().trim().min(3, "Explain what was entered wrongly.").max(300),
    confirmed: z.literal(true, "Please confirm that past usage will be recalculated."),
  }),
]);
