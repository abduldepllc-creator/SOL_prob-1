/**
 * Money is represented as an integer number of paisa (1 rupee = 100 paisa).
 * Never use floating-point rupee values for financial arithmetic.
 *
 * A JS number holds integers exactly up to 2^53 - 1 paisa (~90 trillion rupees),
 * far beyond any electricity bill, so `number` is safe as long as every value
 * is validated as a safe integer.
 */

declare const paisaBrand: unique symbol;
export type Paisa = number & { readonly [paisaBrand]: true };

const PAISA_PER_RUPEE = 100;

export function toPaisa(value: number): Paisa {
  if (!Number.isSafeInteger(value)) {
    throw new RangeError(`Paisa must be a safe integer, received ${value}`);
  }
  return value as Paisa;
}

export function addPaisa(...values: Paisa[]): Paisa {
  return toPaisa(values.reduce<number>((sum, v) => sum + v, 0));
}

export function subtractPaisa(a: Paisa, b: Paisa): Paisa {
  return toPaisa(a - b);
}

/**
 * Parses user-entered rupees ("1,234.50", "Rs. 980", "-15.5") into paisa
 * using string arithmetic only. Returns null for anything ambiguous.
 */
export function parseRupeesToPaisa(input: string): Paisa | null {
  const cleaned = input
    .trim()
    .replace(/^(rs\.?|pkr)\s*/i, "")
    .replace(/,/g, "")
    .trim();
  const match = /^(-)?(\d{1,13})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const [, sign, rupees, fraction = ""] = match;
  const paisa = Number(rupees) * PAISA_PER_RUPEE + Number(fraction.padEnd(2, "0"));
  return toPaisa(sign ? -paisa : paisa);
}

const groupingFormatter = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 });

export interface FormatPaisaOptions {
  /** Show the paisa fraction (".50"). Defaults to false for whole-rupee display. */
  showPaisa?: boolean;
  /** Prefix with "Rs". Defaults to true. */
  currency?: boolean;
}

/** Formats paisa for display using integer math only. */
export function formatPaisa(value: Paisa, options: FormatPaisaOptions = {}): string {
  const { showPaisa = false, currency = true } = options;
  const negative = value < 0;
  const abs = Math.abs(value);
  let rupees = Math.trunc(abs / PAISA_PER_RUPEE);
  let fraction = abs % PAISA_PER_RUPEE;
  if (!showPaisa && fraction >= 50) {
    rupees += 1; // round half up to the nearest rupee
  }
  if (!showPaisa) fraction = 0;
  const body =
    groupingFormatter.format(rupees) +
    (showPaisa ? `.${String(fraction).padStart(2, "0")}` : "");
  return `${negative ? "-" : ""}${currency ? "Rs " : ""}${body}`;
}
