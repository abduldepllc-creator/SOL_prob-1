import { z } from "zod";

import {
  isValidReferenceNumber,
  normalizeReferenceNumber,
  REFERENCE_NUMBER_MAX_LENGTH,
} from "@/domain/connections/reference-number";
import {
  CONNECTION_STATUSES,
  DEFAULT_METER_MULTIPLIER,
  METER_TYPES,
  METERING_MODES,
  RESIDENTIAL_STATUSES,
} from "@/domain/connections/types";
import {
  isPositiveDecimal,
  METER_MULTIPLIER_SPEC,
  parseDecimal,
  SANCTIONED_LOAD_KW_SPEC,
} from "@/domain/shared/decimal";

const REFERENCE_HELP = `Enter the reference / consumer number exactly as printed on your bill (6–${REFERENCE_NUMBER_MAX_LENGTH} letters or digits).`;

const referenceNumber = z
  .string()
  .trim()
  .max(40, REFERENCE_HELP)
  .refine((value) => isValidReferenceNumber(normalizeReferenceNumber(value)), REFERENCE_HELP);

/** Optional decimal: "" -> null, otherwise a normalized positive decimal string. */
function optionalPositiveDecimal(spec: typeof SANCTIONED_LOAD_KW_SPEC, message: string) {
  return z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) return null;
      const parsed = parseDecimal(value, spec);
      if (!parsed || !isPositiveDecimal(parsed, spec.scale)) {
        ctx.addIssue({ code: "custom", message });
        return z.NEVER;
      }
      return parsed;
    });
}

/** "yes" / "no" from the form; missing = no. */
const yesNo = z
  .enum(["yes", "no"], "Choose yes or no.")
  .optional()
  .transform((v) => v === "yes");

const baseFields = {
  nickname: z
    .string()
    .trim()
    .min(1, "Give this connection a nickname, e.g. \"Home\".")
    .max(60, "Keep the nickname under 60 characters."),
  providerId: z.uuid("Select your electricity provider."),
  tariffCategoryId: z.uuid("Select the tariff category shown on your bill."),
  meterType: z.enum(METER_TYPES, "Select a meter type."),
  meteringMode: z.enum(METERING_MODES, "Select a metering mode."),
  sanctionedLoadKw: optionalPositiveDecimal(
    SANCTIONED_LOAD_KW_SPEC,
    "Enter the sanctioned load in kW, e.g. 5 or 7.5 (up to 2 decimals).",
  ),
  meterMultiplier: optionalPositiveDecimal(
    METER_MULTIPLIER_SPEC,
    "Enter a positive multiplier, e.g. 1 (up to 4 decimals).",
  ).transform((value) => value ?? parseDecimal(DEFAULT_METER_MULTIPLIER, METER_MULTIPLIER_SPEC)!),
  status: z.enum(CONNECTION_STATUSES, "Select a status.").default("active"),
  /** As printed on the bill; "" = not confirmed yet. */
  residentialStatus: z
    .enum(["", ...RESIDENTIAL_STATUSES], "Select the status shown on your bill.")
    .optional()
    .transform((v) => (v ? v : null)),
  isPrepaid: yesNo,
  hasNetMetering: yesNo,
};

export const createConnectionSchema = z.object({
  ...baseFields,
  referenceNumber,
});

/** On edit, an empty reference number keeps the stored (encrypted) value. */
export const updateConnectionSchema = z.object({
  ...baseFields,
  referenceNumber: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : undefined))
    .pipe(referenceNumber.optional()),
});

export const connectionStatusSchema = z.enum(CONNECTION_STATUSES);
export const entityIdSchema = z.uuid();

export type CreateConnectionInput = z.output<typeof createConnectionSchema>;
export type UpdateConnectionInput = z.output<typeof updateConnectionSchema>;
