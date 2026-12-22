/**
 * File type detection from the bytes themselves ("magic numbers"). The
 * client-declared name and MIME type are never trusted.
 */

export const FILE_KINDS = ["jpeg", "png", "webp", "pdf"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const IMAGE_KINDS: readonly FileKind[] = ["jpeg", "png", "webp"];
export const BILL_DOCUMENT_KINDS: readonly FileKind[] = ["jpeg", "png", "webp", "pdf"];

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

export const MIME_TYPES: Record<FileKind, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  pdf: "application/pdf",
};

export const EXTENSIONS: Record<FileKind, string> = { jpeg: "jpg", png: "png", webp: "webp", pdf: "pdf" };

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function startsWith(bytes: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (bytes.length < offset + signature.length) return false;
  return signature.every((b, i) => bytes[offset + i] === b);
}

function ascii(text: string): number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

/** Detects the real type of a file from its first bytes, or null if unsupported. */
export function detectFileKind(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "jpeg";
  if (startsWith(bytes, PNG_SIGNATURE)) return "png";
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return "webp";
  if (startsWith(bytes, ascii("%PDF-"))) return "pdf";
  return null;
}
