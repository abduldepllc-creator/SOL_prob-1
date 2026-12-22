#!/usr/bin/env node
/**
 * Copies the OCR and PDF assets the browser needs into public/vendor so they
 * are served by this app (self-hosted, no CDN). Runs on postinstall and
 * before dev/build. public/vendor is gitignored: these files come from
 * node_modules at the exact installed versions.
 *
 *   public/vendor/ocr/worker.min.js                 tesseract.js worker
 *   public/vendor/ocr/core/tesseract-core-*lstm.wasm.js  tesseract.js-core, LSTM-only builds (WASM embedded)
 *   public/vendor/ocr/lang/eng.traineddata.gz       English model (4.0.0_best_int)
 *   public/vendor/pdfjs/pdf.worker.min.mjs          pdf.js worker
 *   public/vendor/pdfjs/standard_fonts/*            fonts for PDFs that do not embed them
 *   public/vendor/pdfjs/wasm/{jbig2,openjpeg,qcms}  image decoders for scanned PDFs
 *                                                  (QuickJS, used only for PDF scripting, is not copied)
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const nm = join(root, "node_modules");
const out = join(root, "public", "vendor");

const copies = [
  [join(nm, "tesseract.js", "dist", "worker.min.js"), join(out, "ocr", "worker.min.js")],
  [join(nm, "@tesseract.js-data", "eng", "4.0.0_best_int", "eng.traineddata.gz"), join(out, "ocr", "lang", "eng.traineddata.gz")],
  [join(nm, "pdfjs-dist", "build", "pdf.worker.min.mjs"), join(out, "pdfjs", "pdf.worker.min.mjs")],
];
const coreDir = join(nm, "tesseract.js-core");
if (existsSync(coreDir)) {
  for (const name of readdirSync(coreDir).filter((n) => /^tesseract-core-(?:relaxedsimd-|simd-)?lstm\.wasm\.js$/.test(n))) {
    copies.push([join(coreDir, name), join(out, "ocr", "core", name)]);
  }
}

const pdfDir = join(nm, "pdfjs-dist");
const fontsDir = join(pdfDir, "standard_fonts");
if (existsSync(fontsDir)) {
  for (const name of readdirSync(fontsDir)) copies.push([join(fontsDir, name), join(out, "pdfjs", "standard_fonts", name)]);
}
const wasmDir = join(pdfDir, "wasm");
if (existsSync(wasmDir)) {
  for (const name of readdirSync(wasmDir).filter((n) => /^(jbig2|openjpeg|qcms)/.test(n) || /^LICENSE_(PDFJS_)?(JBIG2|OPENJPEG|QCMS)$/.test(n))) {
    copies.push([join(wasmDir, name), join(out, "pdfjs", "wasm", name)]);
  }
}

let missing = 0;
let copied = 0;
for (const [from, to] of copies) {
  if (!existsSync(from)) {
    console.warn(`[ocr-assets] missing ${from.slice(root.length + 1)} — run npm install`);
    missing += 1;
    continue;
  }
  if (existsSync(to) && statSync(to).size === statSync(from).size && statSync(to).mtimeMs >= statSync(from).mtimeMs) continue;
  mkdirSync(dirname(to), { recursive: true });
  copyFileSync(from, to);
  copied += 1;
}
console.log(`[ocr-assets] ${copied} copied, ${copies.length - copied - missing} up to date${missing ? `, ${missing} missing` : ""}.`);
// Missing assets only disable bill reading (manual entry always works), so do not fail installs.
