/**
 * Exact arithmetic for estimates. Values are scaled BigInts ({ v, s } means
 * v / 10^s); nothing passes through floating point. Every bill line is
 * rounded once, to the nearest paisa, half away from zero. No official
 * rounding rule was found (docs/tariff-review-2026.md §4), so this is shown
 * to the user as a derived rule.
 */
export interface Scaled {
  v: bigint;
  s: number;
}

const SIGNED_DECIMAL = /^(-)?(\d{1,12})(?:\.(\d{1,8}))?$/;

/** Parses "-1.1948", "675", "36.46"; null when not a plain decimal. */
export function scaled(input: string): Scaled | null {
  const m = SIGNED_DECIMAL.exec(input.trim());
  if (!m) return null;
  const fraction = m[3] ?? "";
  const v = BigInt(`${m[2]}${fraction}`);
  return { v: m[1] ? -v : v, s: fraction.length };
}

export function mustScaled(input: string): Scaled {
  const value = scaled(input);
  if (!value) throw new Error(`Invalid decimal: ${input}`);
  return value;
}

function align(a: Scaled, s: number): bigint {
  return a.v * 10n ** BigInt(s - a.s);
}

export function compare(a: Scaled, b: Scaled): -1 | 0 | 1 {
  const s = Math.max(a.s, b.s);
  const x = align(a, s);
  const y = align(b, s);
  return x === y ? 0 : x < y ? -1 : 1;
}

export function add(a: Scaled, b: Scaled): Scaled {
  const s = Math.max(a.s, b.s);
  return { v: align(a, s) + align(b, s), s };
}

export function sub(a: Scaled, b: Scaled): Scaled {
  return add(a, { v: -b.v, s: b.s });
}

export function mul(a: Scaled, b: Scaled): Scaled {
  return { v: a.v * b.v, s: a.s + b.s };
}

export function max(a: Scaled, b: Scaled): Scaled {
  return compare(a, b) >= 0 ? a : b;
}

export function min(a: Scaled, b: Scaled): Scaled {
  return compare(a, b) <= 0 ? a : b;
}

export const ZERO: Scaled = { v: 0n, s: 0 };

/** Divides and rounds half away from zero to `scale` decimals. */
export function roundTo(a: Scaled, scale: number): Scaled {
  if (a.s <= scale) return { v: align(a, scale), s: scale };
  const divisor = 10n ** BigInt(a.s - scale);
  const negative = a.v < 0n;
  const abs = negative ? -a.v : a.v;
  let q = abs / divisor;
  if ((abs % divisor) * 2n >= divisor) q += 1n;
  return { v: negative ? -q : q, s: scale };
}

/** a * b / c, rounded half away from zero to `scale` decimals (c > 0). */
export function mulDivRound(a: Scaled, b: Scaled, c: Scaled, scale: number): Scaled {
  // (a*b) / c with enough precision: shift the numerator by c's scale and the target scale.
  const numerator = mul(a, b);
  const shift = BigInt(scale + c.s + 1);
  const n = numerator.v * 10n ** shift;
  const q = n / c.v; // scale: numerator.s + scale + c.s + 1 - c.s = numerator.s + scale + 1
  return roundTo({ v: q, s: numerator.s + scale + 1 }, scale);
}

/** Rupee amount -> integer paisa, rounded half away from zero. */
export function toPaisaRounded(rupees: Scaled): number {
  const p = roundTo(rupees, 2).v;
  if (p > BigInt(Number.MAX_SAFE_INTEGER) || p < -BigInt(Number.MAX_SAFE_INTEGER)) throw new Error("Amount out of range");
  return Number(p);
}

/** Normalized decimal string without trailing zeros beyond `minScale`. */
export function format(a: Scaled, minScale = 0): string {
  const negative = a.v < 0n;
  const digits = (negative ? -a.v : a.v).toString().padStart(a.s + 1, "0");
  let int = a.s > 0 ? digits.slice(0, -a.s) : digits;
  let frac = a.s > 0 ? digits.slice(-a.s) : "";
  frac = frac.replace(/0+$/, "");
  if (frac.length < minScale) frac = frac.padEnd(minScale, "0");
  int = int.replace(/^0+(?=\d)/, "");
  return `${negative && (int !== "0" || /[1-9]/.test(frac)) ? "-" : ""}${int}${frac ? `.${frac}` : ""}`;
}
