import type { FileKind } from "./signature";

/**
 * Removes metadata from photos before they are stored — above all GPS
 * location, but also camera serials, timestamps, XMP and text chunks.
 *
 * JPEG: every APPn segment except JFIF (APP0), ICC profiles (APP2) and Adobe
 * colour info (APP14) is dropped, as are comments. If the photo had an EXIF
 * orientation, a minimal new EXIF block containing ONLY the orientation is
 * written back so phone photos still display upright.
 * PNG: eXIf, tEXt, iTXt, zTXt and tIME chunks are dropped.
 * WebP: EXIF and XMP chunks are dropped and the VP8X flags and RIFF size fixed.
 *
 * Malformed files throw MetadataStripError; callers reject the upload rather
 * than store something they could not clean.
 */
export class MetadataStripError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MetadataStripError";
  }
}

export function stripImageMetadata(kind: FileKind, bytes: Uint8Array): Uint8Array {
  switch (kind) {
    case "jpeg":
      return stripJpeg(bytes);
    case "png":
      return stripPng(bytes);
    case "webp":
      return stripWebp(bytes);
    case "pdf":
      return bytes;
  }
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const p of parts) {
    out.set(p, offset);
    offset += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// JPEG
// ---------------------------------------------------------------------------

const KEEP_APP = new Set([0xe0, 0xe2, 0xee]); // APP0 JFIF, APP2 ICC, APP14 Adobe

function readExifOrientation(segment: Uint8Array): number | null {
  // segment = payload after the length field: "Exif\0\0" + TIFF
  if (segment.length < 14 || String.fromCharCode(...segment.subarray(0, 4)) !== "Exif") return null;
  const tiff = segment.subarray(6);
  const view = new DataView(tiff.buffer, tiff.byteOffset, tiff.byteLength);
  const order = String.fromCharCode(tiff[0], tiff[1]);
  if (order !== "II" && order !== "MM") return null;
  const little = order === "II";
  try {
    const ifd0 = view.getUint32(4, little);
    const count = view.getUint16(ifd0, little);
    for (let i = 0; i < count; i++) {
      const entry = ifd0 + 2 + i * 12;
      if (view.getUint16(entry, little) === 0x0112) {
        const value = view.getUint16(entry + 8, little);
        return value >= 1 && value <= 8 ? value : null;
      }
    }
  } catch {
    return null; // RangeError from a truncated block: treat as no orientation
  }
  return null;
}

/** APP1 segment with a big-endian TIFF holding just the Orientation tag. */
function orientationSegment(orientation: number): Uint8Array {
  const payload = [
    ...[0x45, 0x78, 0x69, 0x66, 0x00, 0x00], // "Exif\0\0"
    ...[0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08], // MM, 42, IFD0 at 8
    ...[0x00, 0x01], // one entry
    ...[0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation, 0x00, 0x00],
    ...[0x00, 0x00, 0x00, 0x00], // no next IFD
  ];
  const length = payload.length + 2;
  return new Uint8Array([0xff, 0xe1, length >> 8, length & 0xff, ...payload]);
}

function stripJpeg(bytes: Uint8Array): Uint8Array {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new MetadataStripError("Not a JPEG file.");
  const kept: Uint8Array[] = [];
  let orientation: number | null = null;
  let offset = 2;
  while (offset < bytes.length) {
    if (bytes[offset] !== 0xff) throw new MetadataStripError("Malformed JPEG segment.");
    let marker = bytes[offset + 1];
    while (marker === 0xff) {
      offset += 1; // fill bytes
      marker = bytes[offset + 1];
    }
    if (marker === undefined) throw new MetadataStripError("Truncated JPEG.");
    if (marker === 0xd9) {
      kept.push(bytes.subarray(offset, offset + 2));
      offset += 2;
      break;
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      kept.push(bytes.subarray(offset, offset + 2));
      offset += 2;
      continue;
    }
    if (offset + 4 > bytes.length) throw new MetadataStripError("Truncated JPEG.");
    const length = (bytes[offset + 2] << 8) | bytes[offset + 3];
    const end = offset + 2 + length;
    if (length < 2 || end > bytes.length) throw new MetadataStripError("Truncated JPEG segment.");
    if (marker === 0xda) {
      // Start of scan: entropy-coded data follows until EOI; copy the rest verbatim.
      kept.push(bytes.subarray(offset));
      offset = bytes.length;
      break;
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    if (marker === 0xe1 && orientation === null) orientation = readExifOrientation(bytes.subarray(offset + 4, end));
    if ((isApp && !KEEP_APP.has(marker)) || marker === 0xfe) {
      offset = end; // drop metadata segment / comment
      continue;
    }
    kept.push(bytes.subarray(offset, end));
    offset = end;
  }
  const parts = [bytes.subarray(0, 2)];
  // Place the orientation block right after SOI and any JFIF segment.
  let index = 0;
  if (kept[0] && kept[0][1] === 0xe0) parts.push(kept[index++]);
  if (orientation !== null && orientation !== 1) parts.push(orientationSegment(orientation));
  parts.push(...kept.slice(index));
  return concat(parts);
}

// ---------------------------------------------------------------------------
// PNG
// ---------------------------------------------------------------------------

const DROP_PNG = new Set(["eXIf", "tEXt", "iTXt", "zTXt", "tIME"]);

function stripPng(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const parts: Uint8Array[] = [bytes.subarray(0, 8)];
  let offset = 8;
  let sawEnd = false;
  while (offset < bytes.length) {
    if (offset + 12 > bytes.length) throw new MetadataStripError("Truncated PNG chunk.");
    const length = view.getUint32(offset);
    const end = offset + 12 + length;
    if (end > bytes.length) throw new MetadataStripError("Truncated PNG chunk.");
    const type = String.fromCharCode(...bytes.subarray(offset + 4, offset + 8));
    if (!DROP_PNG.has(type)) parts.push(bytes.subarray(offset, end));
    offset = end;
    if (type === "IEND") {
      sawEnd = true;
      break;
    }
  }
  if (!sawEnd) throw new MetadataStripError("PNG has no end chunk.");
  return concat(parts);
}

// ---------------------------------------------------------------------------
// WebP
// ---------------------------------------------------------------------------

const VP8X_EXIF = 0x08;
const VP8X_XMP = 0x04;

function stripWebp(bytes: Uint8Array): Uint8Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const riffEnd = 8 + view.getUint32(4, true);
  if (riffEnd > bytes.length || riffEnd < 12) throw new MetadataStripError("Truncated WebP file.");
  const chunks: Uint8Array[] = [];
  let offset = 12;
  while (offset < riffEnd) {
    if (offset + 8 > riffEnd) throw new MetadataStripError("Truncated WebP chunk.");
    const type = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    const end = offset + 8 + size + (size % 2);
    if (end > riffEnd) throw new MetadataStripError("Truncated WebP chunk.");
    if (type === "VP8X") {
      const copy = bytes.slice(offset, end);
      copy[8] &= ~(VP8X_EXIF | VP8X_XMP) & 0xff;
      chunks.push(copy);
    } else if (type !== "EXIF" && type !== "XMP ") {
      chunks.push(bytes.subarray(offset, end));
    }
    offset = end;
  }
  const body = concat(chunks);
  const header = new Uint8Array(12);
  header.set(bytes.subarray(0, 12));
  new DataView(header.buffer).setUint32(4, 4 + body.length, true);
  return concat([header, body]);
}
