import type { FileKind } from "./signature";

export const DOCUMENT_KINDS = ["bill", "meter_photo"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Persistence shape — mirrors public.documents. The bytes live in FileStorage at storagePath. */
export interface DocumentRecord {
  id: string;
  userId: string;
  connectionId: string;
  kind: DocumentKind;
  fileKind: FileKind;
  mimeType: string;
  byteSize: number;
  /** "<userId>/<documentId>.<ext>" — random, never derived from the uploaded file name. */
  storagePath: string;
  billId: string | null;
  readingId: string | null;
  createdAt: string;
}

export type NewDocumentRecord = Omit<DocumentRecord, "userId" | "createdAt" | "billId" | "readingId">;

/** Unattached uploads older than this are deleted (the user abandoned the form). */
export const UNATTACHED_DOCUMENT_TTL_MS = 24 * 60 * 60 * 1000;

const STORAGE_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp|pdf)$/;

export function isStoragePath(path: string): boolean {
  return STORAGE_PATH.test(path);
}
