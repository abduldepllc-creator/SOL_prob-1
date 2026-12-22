import { z } from "zod";

import { err, type Result } from "@/types/result";

/**
 * Parses unknown input with a Zod schema and returns a VALIDATION result with
 * per-field messages on failure — the shape server actions send back to forms.
 */
export function validate<S extends z.ZodType>(
  schema: S,
  input: unknown,
  message = "Please correct the highlighted fields.",
): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const { fieldErrors, formErrors } = z.flattenError(parsed.error);
  return err("VALIDATION", formErrors[0] ?? message, fieldErrors as Record<string, string[]>);
}
