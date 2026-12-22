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

/**
 * Like `validate`, but field errors are keyed by the full path joined with
 * dots (e.g. "values.total.value", "lineItems.2.amountPaisa") for nested forms.
 */
export function validateDeep<S extends z.ZodType>(
  schema: S,
  input: unknown,
  message = "Please correct the highlighted fields.",
): Result<z.output<S>> {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { ok: true, value: parsed.data };
  const fieldErrors: Record<string, string[]> = {};
  let formError: string | undefined;
  for (const issue of parsed.error.issues) {
    if (issue.path.length === 0) {
      formError ??= issue.message;
      continue;
    }
    const key = issue.path.map(String).join(".");
    (fieldErrors[key] ??= []).push(issue.message);
  }
  return err("VALIDATION", formError ?? message, fieldErrors);
}
