import { isValidReferenceNumber, normalizeReferenceNumber } from "@/domain/connections/reference-number";
import { parseDecimal } from "@/domain/shared/decimal";
import { parseRupeesToPaisa } from "@/domain/shared/money";
import { isDateKey, isMonthKey } from "@/domain/shared/time";
import { READING_VALUE_SPEC } from "@/domain/readings/types";

import type { BillLineItemType } from "../types";
import { BILL_LAYOUTS, GENERIC_ALIASES, GENERIC_LINE_ITEM_ALIASES } from "./layouts";
import type {
  BillExtraction,
  BillLayoutConfig,
  ExtractedField,
  ExtractedLineItem,
  ExtractedRegister,
  ScalarField,
  TextLine,
} from "./types";

/**
 * Turns bill text into suggested field values for the review screen.
 * Pure and side-effect free: it never logs, stores or returns the text itself.
 *
 * Works best on "Label: value" text. Values printed in table columns below
 * their labels are only guessed from the next line, with low confidence.
 */

export const UNCERTAIN_BELOW = 0.75;
const SAME_LINE = 0.9;
const NEXT_LINE = 0.55;

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];

interface NormalizedLine {
  text: string;
  /** 0–1 multiplier from OCR confidence. */
  quality: number;
}

function normalizeLine(line: TextLine): NormalizedLine {
  const text = line.text
    .toUpperCase()
    .replace(/[|_]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const quality = line.confidence === null ? 1 : Math.max(0, Math.min(100, line.confidence)) / 100;
  return { text, quality };
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function aliasPattern(alias: string): RegExp {
  // Words may be separated by spaces, dots or hyphens in OCR output.
  const words = alias.split(" ").map(escapeRegExp).join("[\\s.\\-]*");
  return new RegExp(`(?:^|[^A-Z])${words}(?![A-Z])\\.?\\s*[:#=\\-]?\\s*`);
}

// ---------------------------------------------------------------------------
// Value parsers
// ---------------------------------------------------------------------------

function year(text: string): number {
  const n = Number(text);
  return text.length === 2 ? 2000 + n : n;
}

function dateKey(y: number, m: number, d: number): string | null {
  const key = `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  return isDateKey(key) ? key : null;
}

/** Day-first dates as printed in Pakistan: 05-JAN-26, 05 Jan 2026, 05/01/2026, 2026-01-05. */
export function parseBillDate(text: string): string | null {
  const t = text.toUpperCase();
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t);
  if (m) return dateKey(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /\b(\d{1,2})[\s\-./]*([A-Z]{3})[A-Z]*[\s\-.,/]*(\d{4}|\d{2})\b/.exec(t);
  if (m && MONTHS.includes(m[2])) return dateKey(year(m[3]), MONTHS.indexOf(m[2]) + 1, Number(m[1]));
  m = /\b(\d{1,2})[\-./](\d{1,2})[\-./](\d{4}|\d{2})\b/.exec(t);
  if (m) return dateKey(year(m[3]), Number(m[2]), Number(m[1]));
  return null;
}

/** Billing month: JAN 26, JAN-2026, January 2026, 01/2026, 2026-01. */
export function parseBillMonth(text: string): string | null {
  const t = text.toUpperCase();
  let m = /\b([A-Z]{3})[A-Z]*[\s\-./,]*(\d{4}|\d{2})\b/.exec(t);
  if (m && MONTHS.includes(m[1])) {
    const key = `${year(m[2])}-${String(MONTHS.indexOf(m[1]) + 1).padStart(2, "0")}`;
    return isMonthKey(key) ? key : null;
  }
  m = /\b(\d{4})-(\d{1,2})\b/.exec(t);
  if (m) {
    const key = `${m[1]}-${m[2].padStart(2, "0")}`;
    return isMonthKey(key) ? key : null;
  }
  m = /\b(\d{1,2})[/\-](\d{4})\b/.exec(t);
  if (m) {
    const key = `${m[2]}-${m[1].padStart(2, "0")}`;
    return isMonthKey(key) ? key : null;
  }
  return null;
}

/** First amount in the text: "Rs. 12,345", "12,345.00", "(1,200)" = credit. */
export function parseBillAmount(text: string): number | null {
  const m = /(\()?(-)?\s*(?:RS\.?|PKR)?\s*(-)?(\d{1,3}(?:,\d{2,3})+|\d+)(\.\d{1,2})?\s*(\))?/i.exec(text);
  if (!m) return null;
  const negative = Boolean((m[1] && m[6]) || m[2] || m[3]);
  const paisa = parseRupeesToPaisa(`${m[4]}${m[5] ?? ""}`);
  if (paisa === null) return null;
  return negative ? -paisa : paisa;
}

function parseNumber(text: string): string | null {
  const m = /(\d[\d,]*(?:\.\d+)?)/.exec(text);
  if (!m) return null;
  const raw = m[1].replace(/,/g, "");
  // Readings have at most 2 decimals; truncating more would invent precision.
  return parseDecimal(raw, READING_VALUE_SPEC);
}

function parseReference(text: string): string | null {
  const m = /([A-Z0-9][A-Z0-9 \-]{5,30}[A-Z0-9])/.exec(text);
  if (!m) return null;
  // Keep only the leading run that looks like a reference (digits, spaces, optional trailing letter).
  const candidate = normalizeReferenceNumber(m[1].replace(/\s+[A-Z]{2,}.*$/, ""));
  return isValidReferenceNumber(candidate) && /\d{6}/.test(candidate) ? candidate : null;
}

// ---------------------------------------------------------------------------
// Field lookup
// ---------------------------------------------------------------------------

function field<T>(value: T | null, confidence: number): ExtractedField<T> {
  if (value === null) return { value: null, confidence: 0, status: "missing" };
  const rounded = Math.round(confidence * 100) / 100;
  return { value, confidence: rounded, status: rounded < UNCERTAIN_BELOW ? "uncertain" : "found" };
}

interface Candidate<T> {
  value: T;
  confidence: number;
}

function findCandidates<T>(
  lines: NormalizedLine[],
  aliases: string[],
  parse: (text: string) => T | null,
  accept: (line: string) => boolean = () => true,
): Candidate<T>[] {
  const out: Candidate<T>[] = [];
  const patterns = aliases.map(aliasPattern);
  lines.forEach((line, index) => {
    if (!accept(line.text)) return;
    for (const pattern of patterns) {
      const match = pattern.exec(line.text);
      if (!match) continue;
      const rest = line.text.slice(match.index + match[0].length);
      const same = parse(rest);
      if (same !== null) {
        out.push({ value: same, confidence: SAME_LINE * line.quality });
      } else if (rest.trim() === "" && lines[index + 1]) {
        const next = parse(lines[index + 1].text);
        if (next !== null) out.push({ value: next, confidence: NEXT_LINE * lines[index + 1].quality });
      }
      break; // the longest/most specific alias that matched wins for this line
    }
  });
  return out;
}

function pick<T>(candidates: Candidate<T>[]): ExtractedField<T> {
  if (candidates.length === 0) return field<T>(null, 0);
  const best = [...candidates].sort((a, b) => b.confidence - a.confidence)[0];
  const conflicting = candidates.some((c) => JSON.stringify(c.value) !== JSON.stringify(best.value));
  return field(best.value, conflicting ? best.confidence * 0.5 : best.confidence);
}

function aliasesFor(layout: BillLayoutConfig, key: ScalarField): string[] {
  // Longest first so "PAYABLE AFTER DUE DATE" is tried before "DUE DATE".
  return [...new Set([...(layout.aliases[key] ?? []), ...GENERIC_ALIASES[key]])].sort((a, b) => b.length - a.length);
}

/** Lines naming another field must not be read as this one (e.g. "DUE DATE" inside "PAYABLE AFTER DUE DATE"). */
function excluding(layout: BillLayoutConfig, ...others: ScalarField[]): (line: string) => boolean {
  const patterns = others.flatMap((k) => aliasesFor(layout, k)).map(aliasPattern);
  return (line) => !patterns.some((p) => p.test(line));
}

// ---------------------------------------------------------------------------
// Layout detection and parsing
// ---------------------------------------------------------------------------

export function detectLayout(lines: readonly TextLine[], providerCode?: string | null): BillLayoutConfig {
  const text = lines.map((l) => normalizeLine(l).text).join("\n");
  const byText = BILL_LAYOUTS.find((l) => l.detect.some((k) => text.includes(k)));
  if (byText) return byText;
  const byProvider = providerCode ? BILL_LAYOUTS.find((l) => l.providerCode === providerCode) : undefined;
  return byProvider ?? BILL_LAYOUTS[0];
}

function registerOf(line: string): "peak" | "off_peak" | "total" {
  if (/OFF[\s\-]*PEAK/.test(line)) return "off_peak";
  if (/\bPEAK\b/.test(line)) return "peak";
  return "total";
}

function lineItemAliases(layout: BillLayoutConfig): [BillLineItemType, string][] {
  const types = Object.keys(GENERIC_LINE_ITEM_ALIASES) as BillLineItemType[];
  return types
    .flatMap((type) =>
      [...(layout.lineItemAliases?.[type] ?? []), ...GENERIC_LINE_ITEM_ALIASES[type]].map((a) => [type, a] as [BillLineItemType, string]),
    )
    .sort((a, b) => b[1].length - a[1].length);
}

function extractLineItems(lines: NormalizedLine[], layout: BillLayoutConfig): ExtractedLineItem[] {
  const aliases = lineItemAliases(layout).map(([type, alias]) => ({ type, alias, pattern: aliasPattern(alias) }));
  const totals = excluding(layout, "amountPayable", "amountAfterDueDate", "unitsBilled");
  const items: ExtractedLineItem[] = [];
  for (const line of lines) {
    if (!totals(line.text)) continue;
    for (const { type, alias, pattern } of aliases) {
      const match = pattern.exec(line.text);
      if (!match) continue;
      const amount = parseBillAmount(line.text.slice(match.index + match[0].length));
      if (amount === null) break;
      const signed = type === "credit" && amount > 0 ? -amount : amount;
      const label = alias.charAt(0) + alias.slice(1).toLowerCase();
      items.push({ type, label, amountPaisa: signed, confidence: Math.round(SAME_LINE * line.quality * 100) / 100 });
      break;
    }
  }
  return items;
}

export function parseBillText(lines: readonly TextLine[], options: { providerCode?: string | null; layoutId?: string } = {}): BillExtraction {
  const layout = (options.layoutId && BILL_LAYOUTS.find((l) => l.id === options.layoutId)) || detectLayout(lines, options.providerCode);
  const normalized = lines.map(normalizeLine).filter((l) => l.text.length > 0);
  const find = <T>(key: ScalarField, parse: (t: string) => T | null, accept?: (line: string) => boolean) =>
    pick(findCandidates(normalized, aliasesFor(layout, key), parse, accept));

  const registers: ExtractedRegister[] = [];
  for (const register of ["total", "peak", "off_peak"] as const) {
    const onRegister = (line: string) => registerOf(line) === register;
    const previousReading = find("previousReading", parseNumber, onRegister);
    const currentReading = find("currentReading", parseNumber, (line) => onRegister(line) && excluding(layout, "previousReading")(line));
    if (previousReading.value !== null || currentReading.value !== null) {
      registers.push({ register, previousReading, currentReading });
    }
  }

  return {
    parserId: layout.id,
    testedOnRealSample: layout.testedOnRealSample,
    referenceNumber: find("referenceNumber", parseReference),
    billingMonth: find("billingMonth", parseBillMonth, excluding(layout, "unitsBilled")),
    issueDate: find("issueDate", parseBillDate),
    readingDate: find("readingDate", parseBillDate),
    dueDate: find("dueDate", parseBillDate, excluding(layout, "amountAfterDueDate", "amountPayable")),
    unitsBilled: find("unitsBilled", parseNumber),
    amountPayablePaisa: find("amountPayable", parseBillAmount, excluding(layout, "amountAfterDueDate")),
    amountAfterDueDatePaisa: find("amountAfterDueDate", parseBillAmount),
    registers,
    lineItems: extractLineItems(normalized, layout),
  };
}
