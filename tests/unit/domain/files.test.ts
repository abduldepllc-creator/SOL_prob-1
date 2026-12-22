import { describe, expect, it } from "vitest";

import { detectFileKind } from "@/domain/files/signature";
import { MetadataStripError, stripImageMetadata } from "@/domain/files/strip-metadata";

const enc = (s: string) => [...s].map((c) => c.charCodeAt(0));
const bytes = (...parts: (number[] | Uint8Array)[]) => new Uint8Array(parts.flatMap((p) => [...p]));
const contains = (haystack: Uint8Array, needle: string) => Buffer.from(haystack).includes(Buffer.from(needle, "latin1"));

const SECRET = "GPS-31.5204N-74.3587E";

function segment(marker: number, payload: number[]): number[] {
  const length = payload.length + 2;
  return [0xff, marker, length >> 8, length & 0xff, ...payload];
}

/** Little-endian EXIF with Orientation=6 and a GPS pointer, plus the secret as trailing data. */
function exifPayload(orientation: number): number[] {
  const tiff = [
    ...enc("II"), 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00,
    0x02, 0x00,
    0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, orientation, 0x00, 0x00, 0x00,
    0x25, 0x88, 0x04, 0x00, 0x01, 0x00, 0x00, 0x00, 0x26, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
    ...enc(SECRET),
  ];
  return [...enc("Exif"), 0, 0, ...tiff];
}

const SCAN = [...segment(0xda, [0x01, 0x01, 0x00, 0x00, 0x3f, 0x00]), 0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9];

function jpeg(orientation = 6): Uint8Array {
  return bytes(
    [0xff, 0xd8],
    segment(0xe0, [...enc("JFIF"), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    segment(0xe1, exifPayload(orientation)),
    segment(0xe1, [...enc("http://ns.adobe.com/xap/1.0/"), 0, ...enc(`<x>${SECRET}</x>`)]),
    segment(0xed, enc(`Photoshop 3.0 ${SECRET}`)),
    segment(0xfe, enc(SECRET)),
    segment(0xdb, Array(65).fill(1)),
    SCAN,
  );
}

function pngChunk(type: string, data: number[]): number[] {
  const len = data.length;
  return [len >>> 24, (len >> 16) & 255, (len >> 8) & 255, len & 255, ...enc(type), ...data, 0, 0, 0, 0];
}

function png(): Uint8Array {
  return bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk("IHDR", Array(13).fill(0)),
    pngChunk("tEXt", enc(`Comment\0${SECRET}`)),
    pngChunk("eXIf", enc(SECRET)),
    pngChunk("iTXt", enc(SECRET)),
    pngChunk("IDAT", [1, 2, 3]),
    pngChunk("IEND", []),
  );
}

function riffChunk(type: string, data: number[]): number[] {
  const len = data.length;
  return [...enc(type), len & 255, (len >> 8) & 255, (len >> 16) & 255, len >>> 24, ...data, ...(len % 2 ? [0] : [])];
}

function webp(): Uint8Array {
  const body = [
    ...enc("WEBP"),
    ...riffChunk("VP8X", [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    ...riffChunk("VP8 ", [9, 9, 9]),
    ...riffChunk("EXIF", enc(SECRET)),
    ...riffChunk("XMP ", enc(SECRET)),
  ];
  const len = body.length;
  return bytes(enc("RIFF"), [len & 255, (len >> 8) & 255, (len >> 16) & 255, len >>> 24], body);
}

describe("file signatures", () => {
  it("detects types from bytes, not names", () => {
    expect(detectFileKind(jpeg())).toBe("jpeg");
    expect(detectFileKind(png())).toBe("png");
    expect(detectFileKind(webp())).toBe("webp");
    expect(detectFileKind(bytes(enc("%PDF-1.7\n")))).toBe("pdf");
  });

  it("rejects fake and unsupported files", () => {
    expect(detectFileKind(bytes(enc("<html><script>alert(1)</script>")))).toBeNull();
    expect(detectFileKind(bytes(enc("GIF89a")))).toBeNull();
    expect(detectFileKind(bytes(enc("RIFF\0\0\0\0WAVE")))).toBeNull();
    expect(detectFileKind(bytes([0x4d, 0x5a, 0x90, 0x00]))).toBeNull(); // .exe
    expect(detectFileKind(new Uint8Array())).toBeNull();
  });
});

describe("photo metadata stripping", () => {
  it("removes EXIF/GPS, XMP, IPTC and comments from JPEG, keeping orientation and image data", () => {
    const input = jpeg(6);
    expect(contains(input, SECRET)).toBe(true);
    const out = stripImageMetadata("jpeg", input);
    expect(contains(out, SECRET)).toBe(false);
    expect(contains(out, "http://ns.adobe.com")).toBe(false);
    expect(contains(out, "JFIF")).toBe(true);
    expect(Buffer.from(out).includes(Buffer.from(SCAN))).toBe(true);
    // Minimal EXIF with only orientation 6, directly after JFIF.
    const exifAt = Buffer.from(out).indexOf(Buffer.from("Exif\0\0", "latin1"));
    expect(exifAt).toBeGreaterThan(0);
    expect(out[exifAt + 6 + 8 + 2 + 9]).toBe(6);
    expect(out.at(-2)).toBe(0xff);
    expect(out.at(-1)).toBe(0xd9);
  });

  it("writes no EXIF at all when orientation is normal", () => {
    const out = stripImageMetadata("jpeg", jpeg(1));
    expect(contains(out, "Exif")).toBe(false);
  });

  it("rejects truncated JPEGs instead of storing them", () => {
    const input = jpeg();
    expect(() => stripImageMetadata("jpeg", input.subarray(0, 30))).toThrow(MetadataStripError);
  });

  it("removes text and EXIF chunks from PNG", () => {
    const out = stripImageMetadata("png", png());
    expect(contains(out, SECRET)).toBe(false);
    expect(contains(out, "IHDR")).toBe(true);
    expect(contains(out, "IDAT")).toBe(true);
    expect(contains(out, "IEND")).toBe(true);
    expect(() => stripImageMetadata("png", png().subarray(0, 40))).toThrow(MetadataStripError);
  });

  it("removes EXIF and XMP from WebP and fixes the header", () => {
    const out = stripImageMetadata("webp", webp());
    expect(contains(out, SECRET)).toBe(false);
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    expect(view.getUint32(4, true)).toBe(out.length - 8);
    const vp8x = Buffer.from(out).indexOf(Buffer.from("VP8X"));
    expect(out[vp8x + 8] & 0x0c).toBe(0);
    expect(contains(out, "VP8 ")).toBe(true);
  });

  it("leaves PDFs unchanged", () => {
    const pdf = bytes(enc("%PDF-1.7\n%%EOF"));
    expect(stripImageMetadata("pdf", pdf)).toBe(pdf);
  });
});
