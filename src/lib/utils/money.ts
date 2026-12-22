import { formatPaisa, toPaisa } from "@/domain/shared/money";

/** Display an integer paisa amount, e.g. 1234550 -> "Rs 12,345.50". */
export function formatRupees(paisa: number, showPaisa = true): string {
  return formatPaisa(toPaisa(paisa), { showPaisa });
}

/** Paisa -> the plain rupee string a form input expects, e.g. 1234550 -> "12345.50". */
export function paisaToInput(paisa: number | null | undefined): string {
  if (paisa === null || paisa === undefined) return "";
  return formatPaisa(toPaisa(paisa), { showPaisa: true, currency: false }).replace(/,/g, "");
}
