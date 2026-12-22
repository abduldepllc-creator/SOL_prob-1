import type { AppError, FieldErrors } from "@/types/result";

/** State shared by server actions and the client forms that call them. */
export type FormState =
  | { status: "idle" }
  | { status: "success"; message: string; redirectTo?: string }
  | { status: "error"; message: string; fieldErrors?: FieldErrors };

export const idleFormState: FormState = { status: "idle" };

export function errorState(error: AppError): FormState {
  return { status: "error", message: error.message, fieldErrors: error.fieldErrors };
}

/** Converts FormData into a plain object of strings for schema validation. */
export function formDataToObject(formData: FormData): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of formData.entries()) {
    if (typeof value === "string" && !key.startsWith("$ACTION")) result[key] = value;
  }
  return result;
}
