import type { DocumentKind } from "@/domain/files/types";

export const BILL_ACCEPT = "image/jpeg,image/png,image/webp,application/pdf,.jpg,.jpeg,.png,.webp,.pdf";
export const PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
const MAX_BYTES = 10 * 1024 * 1024;

export interface UploadedDocument {
  id: string;
  kind: DocumentKind;
  mimeType: string;
  byteSize: number;
}

/**
 * Sends the raw file to the upload route. The quick checks here only give
 * faster feedback; the server checks size and the real file type again.
 */
export async function uploadDocument(
  file: File,
  options: { purpose: DocumentKind; connectionId: string },
): Promise<{ ok: true; document: UploadedDocument } | { ok: false; error: string }> {
  if (file.size === 0) return { ok: false, error: "The file is empty." };
  if (file.size > MAX_BYTES) return { ok: false, error: "The file is larger than 10 MB." };
  const params = new URLSearchParams({ purpose: options.purpose, connectionId: options.connectionId });
  try {
    const response = await fetch(`/api/uploads?${params}`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": "application/octet-stream", "x-bijliwise-upload": "1" },
    });
    const body = (await response.json().catch(() => ({}))) as { document?: UploadedDocument; error?: string };
    if (!response.ok || !body.document) return { ok: false, error: body.error ?? "The upload failed. Please try again." };
    return { ok: true, document: body.document };
  } catch {
    return { ok: false, error: "The upload failed. Check your connection and try again." };
  }
}
