import { z } from "zod";

import { READING_VALUE_SPEC } from "@/domain/readings/types";
import { parseDecimal, SANCTIONED_LOAD_KW_SPEC } from "@/domain/shared/decimal";
import { isDateKey, isMonthKey } from "@/domain/shared/time";

const units = z
  .string()
  .trim()
  .transform((value, ctx) => {
    const parsed = parseDecimal(value.replace(/,/g, ""), READING_VALUE_SPEC);
    if (parsed === null) {
      ctx.addIssue({ code: "custom", message: "Enter units as a number, e.g. 250 (up to 2 decimals)." });
      return z.NEVER;
    }
    return parsed;
  });

/** One meter, one reading period. Units are kWh after the meter multiplier. */
export const estimateRequestSchema = z.object({
  connectionId: z.uuid(),
  meterId: z.uuid(),
  period: z
    .object({
      start: z.string().refine(isDateKey, "Choose the start date."),
      end: z.string().refine(isDateKey, "Choose the end date."),
    })
    .refine((p) => p.end > p.start, "The end date must be after the start date."),
  billingMonth: z.string().refine(isMonthKey, "Choose the billing month."),
  units: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("total"), total: units }),
    z.object({ kind: z.literal("time_of_use"), peak: units, offPeak: units }),
  ]),
  mdiKw: z
    .string()
    .trim()
    .optional()
    .transform((value, ctx) => {
      if (!value) return null;
      const parsed = parseDecimal(value, SANCTIONED_LOAD_KW_SPEC);
      if (parsed === null) {
        ctx.addIssue({ code: "custom", message: "Enter the MDI in kW, e.g. 4.5." });
        return z.NEVER;
      }
      return parsed;
    }),
});
export type EstimateRequest = z.output<typeof estimateRequestSchema>;
