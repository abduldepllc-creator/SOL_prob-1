/**
 * Predictable success/failure envelope returned by repositories and services.
 * Callers branch on `ok` instead of catching exceptions for expected failures
 * (validation, not found, conflicts). Unexpected failures may still throw.
 */

export type AppErrorCode =
  | "VALIDATION"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "UNAVAILABLE"
  | "INTERNAL";

export type FieldErrors = Partial<Record<string, string[]>>;

export interface AppError {
  code: AppErrorCode;
  message: string;
  fieldErrors?: FieldErrors;
}

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; error: AppError };

export function ok<T>(value: T): Result<T> {
  return { ok: true, value };
}

export function err<T = never>(
  code: AppErrorCode,
  message: string,
  fieldErrors?: FieldErrors,
): Result<T> {
  return { ok: false, error: fieldErrors ? { code, message, fieldErrors } : { code, message } };
}
