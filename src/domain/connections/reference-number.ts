/**
 * Consumer / reference number helpers (pure, no crypto).
 *
 * Formats differ by provider (DISCO bills print grouped digits, sometimes with
 * a trailing letter; K-Electric uses account numbers), so validation here is
 * deliberately structural rather than provider-specific. Provider-specific
 * patterns can be layered on later as reference data.
 */

export const REFERENCE_NUMBER_MIN_LENGTH = 6;
export const REFERENCE_NUMBER_MAX_LENGTH = 24;

/** Uppercases and strips spaces, hyphens and slashes used for readability. */
export function normalizeReferenceNumber(input: string): string {
  return input.toUpperCase().replace(/[\s\-/]/g, "");
}

export function isValidReferenceNumber(normalized: string): boolean {
  return (
    normalized.length >= REFERENCE_NUMBER_MIN_LENGTH &&
    normalized.length <= REFERENCE_NUMBER_MAX_LENGTH &&
    /^[A-Z0-9]+$/.test(normalized) &&
    /\d{4}/.test(normalized)
  );
}

export function referenceNumberLast4(normalized: string): string {
  return normalized.slice(-4);
}

/** Display form that reveals only the last four characters. */
export function maskReferenceNumber(last4: string): string {
  return `•••• •••• ${last4}`;
}
