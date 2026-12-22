/** Persistence shape — mirrors public.ocr_extractions. Never contains raw OCR text. */

export const OCR_ENGINES = ["pdf_text", "tesseract"] as const;
export type OcrEngine = (typeof OCR_ENGINES)[number];

export const REFERENCE_CHECK_RESULTS = ["match", "mismatch", "not_detected"] as const;
export type ReferenceCheckResult = (typeof REFERENCE_CHECK_RESULTS)[number];

export interface OcrExtractionRecord {
  id: string;
  userId: string;
  billId: string;
  documentId: string | null;
  engine: OcrEngine;
  parserId: string;
  parserTestedOnRealSample: boolean;
  pageCount: number;
  durationMs: number | null;
  /** Field name -> confidence 0–1. Numbers only. */
  fieldConfidence: Record<string, number>;
  referenceCheck: ReferenceCheckResult;
  createdAt: string;
}

export type NewOcrExtraction = Omit<OcrExtractionRecord, "id" | "userId" | "billId" | "createdAt">;
