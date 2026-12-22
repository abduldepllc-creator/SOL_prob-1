import type { BillFieldSource, BillLineItemType, BillTrackedField } from "@/domain/bills/types";

export const LINE_ITEM_TYPE_LABELS: Record<BillLineItemType, string> = {
  energy: "Energy charges",
  fixed_charges: "Fixed charges",
  fpa: "Fuel price adjustment (FPA)",
  quarterly_adjustment: "Quarterly tariff adjustment",
  taxes: "Taxes and duties",
  arrears: "Arrears",
  credit: "Credit / adjustment",
  other: "Other",
};

export const FIELD_LABELS: Record<BillTrackedField, string> = {
  billingMonth: "Billing month",
  issueDate: "Issue date",
  readingDate: "Reading date",
  dueDate: "Due date",
  unitsBilled: "Units billed",
  amountPayable: "Amount payable",
  amountAfterDueDate: "Amount after due date",
  tariffCategoryId: "Tariff category",
  registers: "Meter readings on the bill",
  lineItems: "Charges",
};

export const SOURCE_LABELS: Record<BillFieldSource, string> = {
  extracted: "Read from document",
  corrected: "Read, then corrected by you",
  manual: "Entered by you",
};

export const REGISTER_LABELS = { total: "Total", peak: "Peak", off_peak: "Off-peak" } as const;
