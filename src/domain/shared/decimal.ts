/**
 * Fixed-point decimal helpers for non-monetary quantities such as sanctioned
 * load (kW), meter multipliers and, in later phases, meter readings and tariff
 * rates. Values are kept as normalized strings (e.g. "5.00") so they map
 * losslessly onto PostgreSQL `numeric(p, s)` columns, and arithmetic is done
 * on scaled BigInts — never on JS floating-point numbers.
 */

export interface DecimalSpec {
  /** Maximum digits before the decimal point (precision - scale). */
  maxIntegerDigits: number;
  /** Digits after the decimal point (the column's scale). */
  scale: number;
}

/** numeric(8,2) — sanctioned load in kW. */
export const SANCTIONED_LOAD_KW_SPEC: DecimalSpec = { maxIntegerDigits: 6, scale: 2 };
/** numeric(10,4) — meter multiplying factor. */
export const METER_MULTIPLIER_SPEC: DecimalSpec = { maxIntegerDigits: 6, scale: 4 };

/**
 * Parses a non-negative decimal string and normalizes it to the spec's scale.
 * Returns null when the input is not a plain decimal, is negative, or would not
 * fit the column without rounding.
 */
export function parseDecimal(input: string, spec: DecimalSpec): string | null {
  const trimmed = input.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return null;
  const integerPart = match[1].replace(/^0+(?=\d)/, "");
  const fractionPart = match[2] ?? "";
  if (integerPart.length > spec.maxIntegerDigits) return null;
  if (fractionPart.length > spec.scale) {
    // Reject instead of silently rounding — only trailing zeros may be dropped.
    if (!/^0*$/.test(fractionPart.slice(spec.scale))) return null;
  }
  const normalizedFraction = fractionPart.slice(0, spec.scale).padEnd(spec.scale, "0");
  return spec.scale > 0 ? `${integerPart}.${normalizedFraction}` : integerPart;
}

/** Converts a normalized decimal string to a BigInt scaled by 10^scale. */
export function toScaledBigInt(value: string, scale: number): bigint {
  const [integerPart, fractionPart = ""] = value.split(".");
  return BigInt(integerPart + fractionPart.padEnd(scale, "0").slice(0, scale));
}

export function compareDecimal(a: string, b: string, scale: number): -1 | 0 | 1 {
  const x = toScaledBigInt(a, scale);
  const y = toScaledBigInt(b, scale);
  return x === y ? 0 : x < y ? -1 : 1;
}

export function isPositiveDecimal(value: string, scale: number): boolean {
  return toScaledBigInt(value, scale) > BigInt(0);
}

/** Removes insignificant trailing zeros for display: "5.00" -> "5", "1.2500" -> "1.25". */
export function formatDecimal(value: string): string {
  if (!value.includes(".")) return value;
  return value.replace(/\.?0+$/, "");
}
