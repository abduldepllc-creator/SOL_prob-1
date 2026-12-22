import type { BillLayoutConfig, ScalarField } from "./types";
import type { BillLineItemType } from "../types";

/**
 * Label aliases. These are guesses at common wording, NOT verified layouts:
 * no parser here has been tested on a real bill, and `testedOnRealSample`
 * stays false until one is. Do not change that flag without a real sample.
 */

export const GENERIC_ALIASES: Record<ScalarField, string[]> = {
  referenceNumber: ["REFERENCE NO", "REFERENCE NUMBER", "REF NO", "CONSUMER NO", "ACCOUNT NO", "CONTRACT ACCOUNT"],
  billingMonth: ["BILL MONTH", "BILLING MONTH", "MONTH"],
  issueDate: ["ISSUE DATE", "BILL DATE", "DATE OF ISSUE"],
  readingDate: ["READING DATE", "METER READING DATE", "DATE OF READING"],
  dueDate: ["DUE DATE", "LAST DATE"],
  unitsBilled: ["UNITS CONSUMED", "UNITS BILLED", "TOTAL UNITS", "UNITS"],
  amountPayable: ["PAYABLE WITHIN DUE DATE", "AMOUNT PAYABLE", "TOTAL PAYABLE", "NET PAYABLE", "AMOUNT DUE"],
  amountAfterDueDate: ["PAYABLE AFTER DUE DATE", "AMOUNT AFTER DUE DATE", "LATE PAYMENT AMOUNT", "AFTER DUE DATE"],
  previousReading: ["PREVIOUS READING", "PREV READING", "PREVIOUS"],
  currentReading: ["PRESENT READING", "CURRENT READING", "PRESENT", "CURRENT"],
};

export const GENERIC_LINE_ITEM_ALIASES: Record<BillLineItemType, string[]> = {
  energy: ["COST OF ELECTRICITY", "ENERGY CHARGES", "ENERGY CHARGE", "VARIABLE CHARGES"],
  fixed_charges: ["FIXED CHARGES", "FIXED CHARGE", "METER RENT"],
  fpa: ["FUEL PRICE ADJUSTMENT", "FUEL ADJUSTMENT", "FPA", "FCA"],
  quarterly_adjustment: ["QUARTERLY ADJUSTMENT", "QTR TARIFF ADJ", "QTA"],
  taxes: ["GST", "GENERAL SALES TAX", "SALES TAX", "INCOME TAX", "ELECTRICITY DUTY", "ED", "EXTRA TAX", "FURTHER TAX"],
  arrears: ["ARREARS", "ARREAR"],
  credit: ["CREDIT", "SUBSIDY", "RELIEF", "REBATE"],
  other: ["TV FEE", "PTV FEE", "OTHER CHARGES", "SURCHARGE"],
};

const DISCO_DETECT = (code: string, name: string) => [code, name.toUpperCase()];

export const BILL_LAYOUTS: readonly BillLayoutConfig[] = [
  {
    id: "generic",
    providerCode: null,
    displayName: "Generic layout",
    detect: [],
    aliases: {},
    testedOnRealSample: false,
  },
  ...(
    [
      ["LESCO", "Lahore Electric Supply Company"],
      ["IESCO", "Islamabad Electric Supply Company"],
      ["FESCO", "Faisalabad Electric Supply Company"],
      ["GEPCO", "Gujranwala Electric Power Company"],
      ["MEPCO", "Multan Electric Power Company"],
      ["PESCO", "Peshawar Electric Supply Company"],
      ["HESCO", "Hyderabad Electric Supply Company"],
      ["SEPCO", "Sukkur Electric Power Company"],
      ["QESCO", "Quetta Electric Supply Company"],
    ] as const
  ).map(
    ([code, name]): BillLayoutConfig => ({
      id: code.toLowerCase(),
      providerCode: code,
      displayName: `${code} (unverified)`,
      detect: DISCO_DETECT(code, name),
      aliases: {},
      testedOnRealSample: false,
    }),
  ),
  {
    id: "k-electric",
    providerCode: "K-ELECTRIC",
    displayName: "K-Electric (unverified)",
    detect: ["K-ELECTRIC", "K ELECTRIC", "KE BILL"],
    aliases: { referenceNumber: ["ACCOUNT NUMBER", "CONTRACT ACCOUNT NO"] },
    testedOnRealSample: false,
  },
];

export function findLayout(id: string): BillLayoutConfig | undefined {
  return BILL_LAYOUTS.find((l) => l.id === id);
}
