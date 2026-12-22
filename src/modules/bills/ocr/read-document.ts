"use client";

import type { OcrEngine } from "@/domain/bills/extraction";
import type { TextLine } from "@/domain/bills/ocr/types";

/**
 * Reads the text of a bill in the browser. Nothing here is sent anywhere:
 * the text lines stay in memory, are parsed into fields, and are dropped.
 * Never log the lines — they contain the customer's name, address and
 * reference number.
 *
 * PDFs: the embedded text layer is used when present (exact text). Scanned
 * PDFs (no text layer) are rendered page by page and read with OCR.
 * Images: read with OCR (Tesseract.js, English, self-hosted assets).
 * The OCR and PDF code is loaded only when this function is first called.
 */

const ASSETS = {
  pdfWorker: "/vendor/pdfjs/pdf.worker.min.mjs",
  pdfFonts: "/vendor/pdfjs/standard_fonts/",
  pdfWasm: "/vendor/pdfjs/wasm/",
  ocrWorker: "/vendor/ocr/worker.min.js",
  ocrCore: "/vendor/ocr/core",
  ocrLang: "/vendor/ocr/lang",
};
const MAX_PDF_PAGES = 4;
const MAX_OCR_PAGES = 2;
/** A text layer shorter than this is treated as "no text" (scanned PDF). */
const MIN_TEXT_LAYER_CHARS = 40;

export interface ReadProgress {
  stage: "loading" | "reading_pdf" | "rendering" | "ocr";
  /** 0–1 for the current stage, when known. */
  progress: number | null;
}

export interface DocumentText {
  engine: OcrEngine;
  pageCount: number;
  lines: TextLine[];
  /** Page images for the review screen (object URLs or data URLs). Revoke with releasePreviews(). */
  previews: string[];
  durationMs: number;
}

export class DocumentReadError extends Error {
  constructor(public readonly reason: "unsupported" | "assets_missing" | "no_text" | "failed") {
    super(reason);
    this.name = "DocumentReadError";
  }
}

export function releasePreviews(previews: string[]) {
  for (const url of previews) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
}

export async function readBillDocument(file: File, onProgress: (p: ReadProgress) => void = () => {}): Promise<DocumentText> {
  const started = performance.now();
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name);
  const isImage = /^image\/(jpeg|png|webp)$/.test(file.type);
  if (!isPdf && !isImage) throw new DocumentReadError("unsupported");

  try {
    if (isPdf) {
      const result = await readPdf(file, onProgress);
      return { ...result, durationMs: Math.round(performance.now() - started) };
    }
    onProgress({ stage: "loading", progress: null });
    const lines = await ocrImages([file], onProgress);
    if (lines.length === 0) throw new DocumentReadError("no_text");
    return { engine: "tesseract", pageCount: 1, lines, previews: [URL.createObjectURL(file)], durationMs: Math.round(performance.now() - started) };
  } catch (error) {
    if (error instanceof DocumentReadError) throw error;
    // Deliberately do not include the error message: it can echo document content.
    throw new DocumentReadError(isAssetError(error) ? "assets_missing" : "failed");
  }
}

function isAssetError(error: unknown) {
  const text = error instanceof Error ? error.message : String(error);
  return /importScripts|Failed to fetch|NetworkError|404|load.*(core|worker|traineddata)/i.test(text);
}

async function readPdf(file: File, onProgress: (p: ReadProgress) => void): Promise<Omit<DocumentText, "durationMs">> {
  onProgress({ stage: "reading_pdf", progress: null });
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = ASSETS.pdfWorker;
  const task = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    standardFontDataUrl: ASSETS.pdfFonts,
    wasmUrl: ASSETS.pdfWasm,
    // Bills never need PDF scripting or forms.
    enableXfa: false,
  });
  const doc = await task.promise;
  try {
    const pageCount = Math.min(doc.numPages, MAX_PDF_PAGES);
    const lines: TextLine[] = [];
    for (let n = 1; n <= pageCount; n += 1) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      lines.push(...groupPdfItems(content.items as PdfTextItem[]));
      onProgress({ stage: "reading_pdf", progress: n / pageCount });
    }

    // Render pages for the review screen (and for OCR when there is no text layer).
    const hasText = lines.reduce((sum, l) => sum + l.text.replace(/\s/g, "").length, 0) >= MIN_TEXT_LAYER_CHARS;
    const renderCount = Math.min(pageCount, MAX_OCR_PAGES);
    const canvases: HTMLCanvasElement[] = [];
    for (let n = 1; n <= renderCount; n += 1) {
      onProgress({ stage: "rendering", progress: (n - 1) / renderCount });
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      canvases.push(canvas);
    }
    const previews = await Promise.all(canvases.map(canvasToUrl));

    if (hasText) return { engine: "pdf_text", pageCount, lines, previews };
    const ocrLines = await ocrImages(canvases, onProgress);
    if (ocrLines.length === 0) {
      releasePreviews(previews);
      throw new DocumentReadError("no_text");
    }
    return { engine: "tesseract", pageCount: renderCount, lines: ocrLines, previews };
  } finally {
    void task.destroy();
  }
}

interface PdfTextItem {
  str?: string;
  transform?: number[];
  height?: number;
}

/** Groups PDF text items into visual lines (same baseline), left to right. */
export function groupPdfItems(items: readonly PdfTextItem[]): TextLine[] {
  const rows: { y: number; height: number; parts: { x: number; text: string }[] }[] = [];
  for (const item of items) {
    if (!item.str || !item.transform) continue;
    const x = item.transform[4];
    const y = item.transform[5];
    const height = item.height || 10;
    const row = rows.find((r) => Math.abs(r.y - y) <= Math.max(2, Math.min(r.height, height) * 0.5));
    if (row) row.parts.push({ x, text: item.str });
    else rows.push({ y, height, parts: [{ x, text: item.str }] });
  }
  return rows
    .sort((a, b) => b.y - a.y)
    .map((r) => ({
      text: r.parts
        .sort((a, b) => a.x - b.x)
        .map((p) => p.text)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
      confidence: null,
    }))
    .filter((l) => l.text.length > 0);
}

function canvasToUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob ? URL.createObjectURL(blob) : canvas.toDataURL("image/png")), "image/png");
  });
}

async function ocrImages(images: (File | HTMLCanvasElement)[], onProgress: (p: ReadProgress) => void): Promise<TextLine[]> {
  const { createWorker, OEM } = await import("tesseract.js");
  let page = 0;
  const worker = await createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: ASSETS.ocrWorker,
    corePath: ASSETS.ocrCore,
    langPath: ASSETS.ocrLang,
    gzip: true,
    workerBlobURL: false,
    // Progress only: never pass recognized text to the logger.
    logger: (m) => {
      if (m.status === "recognizing text") onProgress({ stage: "ocr", progress: (page + m.progress) / images.length });
      else onProgress({ stage: "loading", progress: typeof m.progress === "number" ? m.progress : null });
    },
    errorHandler: () => {},
  });
  try {
    const lines: TextLine[] = [];
    for (; page < images.length; page += 1) {
      const { data } = await worker.recognize(images[page], {}, { blocks: true, text: false });
      for (const block of data.blocks ?? []) {
        for (const paragraph of block.paragraphs) {
          for (const line of paragraph.lines) {
            const text = line.text.replace(/\s+/g, " ").trim();
            if (text) lines.push({ text, confidence: line.confidence });
          }
        }
      }
    }
    return lines;
  } finally {
    await worker.terminate();
  }
}
