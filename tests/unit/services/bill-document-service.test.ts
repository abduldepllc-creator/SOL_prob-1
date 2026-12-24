import { describe, expect, it } from "vitest";

import { DEMO_ACCOUNTS } from "@/data/mock/demo-accounts";
import { createMockFileStorage } from "@/data/storage/mock-file-storage";
import { MAX_UPLOAD_BYTES } from "@/domain/files/signature";
import { createBillService } from "@/services/bill-service";
import { createConnectionService } from "@/services/connection-service";
import { createDocumentService } from "@/services/document-service";
import { createUsageService } from "@/services/usage-service";

import { createTestContext } from "../../support/test-repositories";

const [demo, neighbour] = DEMO_ACCOUNTS;
const HOME = "e0000000-0000-4000-8000-000000000001";
const NEIGHBOUR_FLAT = "e0000000-0000-4000-8000-000000000003";

/** Tiny but structurally valid synthetic files (never real bills). */
const PDF = new TextEncoder().encode("%PDF-1.4\n% synthetic test bill\n%%EOF\n");
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0, 0x90, 0x77, 0x53, 0xde,
  0, 0, 0, 5, 0x74, 0x45, 0x58, 0x74, 0x47, 0x50, 0x53, 0x3a, 0x31, 0, 0, 0, 0, // tEXt "GPS:1"
  0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
]);

function setup() {
  const ctx = createTestContext();
  const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
  const documents = createDocumentService({ repos: ctx.repos, files, logger: { error: () => undefined, warn: () => undefined } });
  const bills = createBillService({ repos: ctx.repos, protector: ctx.protector, documents });
  const connections = createConnectionService({ repos: ctx.repos, protector: ctx.protector, documents });
  return { ...ctx, files, documents, bills, connections };
}

const manualBill = (overrides: Record<string, unknown> = {}) => ({
  connectionId: HOME,
  billingMonth: "2026-12",
  issueDate: "2026-12-05",
  readingDate: "2026-12-01",
  dueDate: "2026-12-20",
  unitsBilled: "310",
  amountPayablePaisa: "16,421.50",
  amountAfterDueDatePaisa: "17,662",
  tariffCategoryId: "",
  registers: { total: { previousReading: "10,250", currentReading: "10560" } },
  lineItems: [
    { type: "energy", label: "Energy charges", amountPaisa: "12,400" },
    { type: "taxes", label: "GST", amountPaisa: "4,021.50" },
  ],
  ...overrides,
});

describe("bill service", () => {
  it("adds a manual bill (no file, no OCR) with exact paisa and reconciles it", async () => {
    const { bills } = setup();
    const created = await bills.create(demo.id, manualBill());
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    expect(created.value.warnings).toEqual([]);
    const view = await bills.get(demo.id, created.value.id);
    expect(view).toMatchObject({
      ok: true,
      value: {
        billingMonth: "2026-12",
        amountPayablePaisa: 1_642_150,
        amountAfterDueDatePaisa: 1_766_200,
        unitsBilled: "310.00",
        entryMethod: "manual",
        fieldSources: {},
        registers: [{ register: "total", previousReading: "10250.00", currentReading: "10560.00" }],
      },
    });
  });

  it("prevents a duplicate bill for the same connection and month", async () => {
    const { bills } = setup();
    expect((await bills.create(demo.id, manualBill())).ok).toBe(true);
    const duplicate = await bills.create(demo.id, manualBill({ amountPayablePaisa: "1" }));
    expect(!duplicate.ok && duplicate.error.code).toBe("CONFLICT");
    expect(!duplicate.ok && duplicate.error.fieldErrors?.billingMonth).toBeTruthy();
  });

  it("saves a bill that does not reconcile, with neutral warnings", async () => {
    const { bills } = setup();
    const created = await bills.create(demo.id, manualBill({ unitsBilled: "300", amountPayablePaisa: "20,000", amountAfterDueDatePaisa: "21,000" }));
    if (!created.ok) throw new Error("not saved");
    expect(created.value.warnings.map((w) => w.code).sort()).toEqual(["line_items_total_mismatch", "units_mismatch"]);
    expect(created.value.warnings.map((w) => w.message).join(" ")).not.toMatch(/provider|DISCO|overcharg/i);
  });

  it("filters bills by connection and month range", async () => {
    const { bills } = setup();
    const all = await bills.list(demo.id);
    expect(all.length).toBeGreaterThan(3);
    expect(all.every((b) => b.connection.nickname.endsWith("(Demo)"))).toBe(true);
    const home = await bills.list(demo.id, { connectionId: HOME });
    expect(home.every((b) => b.connection.id === HOME)).toBe(true);
    const recent = await bills.list(demo.id, { from: "2026-10", to: "2026-11" });
    expect(recent.every((b) => b.billingMonth >= "2026-10" && b.billingMonth <= "2026-11")).toBe(true);
    // The deliberately unbalanced demo bill shows a warning.
    expect(all.some((b) => b.warningCount > 0)).toBe(true);
  });

  it("works out provenance on the server from the values as read (P2-6)", async () => {
    const { bills, documents } = setup();
    const upload = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: PDF });
    if (!upload.ok) throw new Error("upload");
    const created = await bills.create(
      demo.id,
      // A forged claim from the browser is stripped by the schema and ignored.
      { ...manualBill({ documentId: upload.value.id }), fieldSources: { issueDate: "extracted", dueDate: "extracted" } },
      {
        extraction: { engine: "pdf_text", parserId: "generic", pageCount: 1, durationMs: 120, fieldConfidence: { amountPayable: 0.9 } },
        detectedReference: "DEMO 0000 0000 1001",
        readValues: {
          amountPayablePaisa: "16421.50", // same value, different formatting -> extracted
          unitsBilled: "310",
          dueDate: "2026-12-19", // changed before saving -> corrected
          billingMonth: "not a month", // read value is invalid -> corrected
          lineItems: [{ type: "energy", label: "Energy charges", amountPaisa: "12,400" }], // one item added -> corrected
          tariffCategoryId: "c1000000-0000-4000-8000-000000000001", // never read from a document -> manual
        },
      },
    );
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    const view = await bills.get(demo.id, created.value.id);
    if (!view.ok) throw new Error("view");
    expect(view.value.entryMethod).toBe("document");
    expect(view.value.fieldSources).toEqual({
      billingMonth: "corrected",
      issueDate: "manual",
      readingDate: "manual",
      dueDate: "corrected",
      unitsBilled: "extracted",
      amountPayable: "extracted",
      amountAfterDueDate: "manual",
      tariffCategoryId: "manual",
      registers: "manual",
      lineItems: "corrected",
    });
    expect(view.value.extraction).toMatchObject({ parserId: "generic", parserTestedOnRealSample: false, referenceCheck: "match" });
    expect(JSON.stringify(view.value)).not.toContain("0000 1001");

    const edited = await bills.update(demo.id, created.value.id, manualBill({ amountPayablePaisa: "16,500" }));
    expect(edited.ok).toBe(true);
    const after = await bills.get(demo.id, created.value.id);
    expect(after.ok && after.value.fieldSources).toMatchObject({ amountPayable: "corrected", unitsBilled: "extracted" });
  });

  it("ignores read values and provenance for a bill without a document", async () => {
    const { bills } = setup();
    const created = await bills.create(demo.id, { ...manualBill(), fieldSources: { amountPayable: "extracted" } }, {
      readValues: { amountPayablePaisa: "16,421.50" },
    });
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    const view = await bills.get(demo.id, created.value.id);
    expect(view.ok && view.value).toMatchObject({ entryMethod: "manual", fieldSources: {} });
  });

  it("treats malformed read values as nothing read", async () => {
    const { bills, documents } = setup();
    const upload = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: PDF });
    if (!upload.ok) throw new Error("upload");
    const created = await bills.create(demo.id, manualBill({ documentId: upload.value.id }), { readValues: ["amountPayablePaisa"] });
    if (!created.ok) throw new Error(JSON.stringify(created.error));
    const view = await bills.get(demo.id, created.value.id);
    expect(view.ok && Object.values(view.value.fieldSources).every((s) => s === "manual")).toBe(true);
  });

  it("warns when the detected reference number does not match, keeping numbers masked", async () => {
    const { bills } = setup();
    const match = await bills.checkReference(demo.id, HOME, "DEMO-0000-0000-1001");
    expect(match).toMatchObject({ ok: true, value: { result: "match" } });
    const mismatch = await bills.checkReference(demo.id, HOME, "07 11234 1234567 U");
    expect(mismatch).toMatchObject({ ok: true, value: { result: "mismatch", detectedMasked: "•••• •••• 567U" } });
    const none = await bills.checkReference(demo.id, HOME, null);
    expect(none).toMatchObject({ ok: true, value: { result: "not_detected", detectedMasked: null } });
    const other = await bills.checkReference(neighbour.id, HOME, "DEMO 0000 0000 1001");
    expect(!other.ok && other.error.code).toBe("NOT_FOUND");
  });

  it("deletes a bill together with its uploaded file", async () => {
    const { bills, documents, files } = setup();
    const upload = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: PDF });
    if (!upload.ok) throw new Error("upload");
    const created = await bills.create(demo.id, manualBill({ documentId: upload.value.id }));
    if (!created.ok) throw new Error("create");
    expect(await files.list()).toHaveLength(1);
    expect((await bills.remove(demo.id, created.value.id)).ok).toBe(true);
    expect(await files.list()).toEqual([]);
    expect((await documents.read(demo.id, upload.value.id)).ok).toBe(false);
  });

  it("never exposes or changes another user's bills", async () => {
    const { bills } = setup();
    const [mine] = await bills.list(demo.id);
    expect(await bills.list(neighbour.id)).toEqual([]);
    expect((await bills.get(neighbour.id, mine.id)).ok).toBe(false);
    expect((await bills.update(neighbour.id, mine.id, manualBill())).ok).toBe(false);
    expect((await bills.remove(neighbour.id, mine.id)).ok).toBe(false);
    const onTheirConnection = await bills.create(neighbour.id, manualBill());
    expect(!onTheirConnection.ok && onTheirConnection.error.code).toBe("NOT_FOUND");
    expect((await bills.get(demo.id, mine.id)).ok).toBe(true);
  });
});

describe("document service (uploads)", () => {
  it("accepts real images and strips their metadata", async () => {
    const { documents } = setup();
    const upload = await documents.upload(demo.id, { purpose: "meter_photo", connectionId: HOME, bytes: PNG });
    if (!upload.ok) throw new Error(JSON.stringify(upload.error));
    expect(upload.value).toMatchObject({ kind: "meter_photo", mimeType: "image/png" });
    const read = await documents.read(demo.id, upload.value.id);
    if (!read.ok) throw new Error("read");
    expect(Buffer.from(read.value.bytes).includes(Buffer.from("GPS:1"))).toBe(false);
    expect(read.value.document.storagePath).toMatch(new RegExp(`^${demo.id}/[0-9a-f-]{36}\\.png$`));
  });

  it("rejects fake file types whatever their declared name", async () => {
    const { documents, files } = setup();
    const html = new TextEncoder().encode("<html><script>alert(1)</script></html>");
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    for (const bytes of [html, svg, new TextEncoder().encode("GIF89a....")]) {
      const result = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes });
      expect(!result.ok && result.error.code).toBe("VALIDATION");
    }
    const pdfAsPhoto = await documents.upload(demo.id, { purpose: "meter_photo", connectionId: HOME, bytes: PDF });
    expect(!pdfAsPhoto.ok && pdfAsPhoto.error.message).toMatch(/not a JPG, PNG or WebP/);
    expect(await files.list()).toEqual([]);
  });

  it("rejects oversized and empty files", async () => {
    const { documents } = setup();
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(PDF);
    const tooBig = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: big });
    expect(!tooBig.ok && tooBig.error.message).toMatch(/10 MB/);
    const empty = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: new Uint8Array() });
    expect(!empty.ok && empty.error.message).toMatch(/empty/);
  });

  it("serves files only to their owner and uploads only to the owner's connections", async () => {
    const { documents } = setup();
    const upload = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: PDF });
    if (!upload.ok) throw new Error("upload");
    expect((await documents.read(neighbour.id, upload.value.id)).ok).toBe(false);
    expect((await documents.discard(neighbour.id, upload.value.id)).ok).toBe(false);
    expect((await documents.read(demo.id, upload.value.id)).ok).toBe(true);
    const intoTheirs = await documents.upload(demo.id, { purpose: "bill", connectionId: NEIGHBOUR_FLAT, bytes: PDF });
    expect(!intoTheirs.ok && intoTheirs.error.code).toBe("NOT_FOUND");
    expect((await documents.read(demo.id, "../../etc/passwd")).ok).toBe(false);
  });

  it("sweeps abandoned uploads and orphaned files", async () => {
    const ctx = createTestContext();
    const files = createMockFileStorage({ mode: "memory", root: ".data/test-uploads" });
    let clock = new Date("2026-12-01T00:00:00Z");
    const documents = createDocumentService({ repos: ctx.repos, files, now: () => clock, logger: { error: () => undefined, warn: () => undefined } });
    const upload = await documents.upload(demo.id, { purpose: "bill", connectionId: HOME, bytes: PDF });
    if (!upload.ok) throw new Error("upload");
    const orphan = `${demo.id}/00000000-0000-4000-8000-00000000abcd.pdf`;
    await files.put(orphan, PDF);
    expect(await documents.sweep()).toEqual({ abandoned: 0, orphans: 1 });
    clock = new Date(Date.now() + 2 * 86_400_000);
    expect(await documents.sweep()).toEqual({ abandoned: 1, orphans: 0 });
    expect(await files.list()).toEqual([]);
  });

  it("deleting a connection removes its bills, readings and files", async () => {
    const { connections, documents, files, repos } = setup();
    const upload = await documents.upload(demo.id, { purpose: "meter_photo", connectionId: HOME, bytes: PNG });
    if (!upload.ok) throw new Error("upload");
    expect((await connections.remove(demo.id, HOME)).ok).toBe(true);
    expect(await files.list()).toEqual([]);
    expect(await repos.readings.listByConnection(demo.id, HOME)).toEqual([]);
    expect(await repos.bills.list(demo.id, { connectionId: HOME })).toEqual([]);
  });
});

describe("usage and timeline", () => {
  it("builds a timeline of readings, bills, meter changes and missing periods", async () => {
    const ctx = createTestContext();
    const usage = createUsageService({ repos: ctx.repos, now: () => new Date("2026-12-01T12:00:00Z") });
    const result = await usage.connectionUsage(demo.id, HOME);
    if (!result.ok) throw new Error("usage");
    const types = new Set(result.value.events.map((e) => e.type));
    for (const type of ["reading", "bill", "meter_installed", "meter_removed", "missing"]) expect(types).toContain(type);
    expect(result.value.hasUsage).toBe(true);
    expect(result.value.thresholdDays).toBe(10);
    expect(result.value.unusual.length).toBeGreaterThan(0);
    // Superseded readings stay visible in the timeline.
    expect(result.value.events.some((e) => e.type === "reading" && e.superseded)).toBe(true);
    // Gaps are null, never zero.
    const days = result.value.series.day.buckets;
    expect(days.some((b) => b.units === null)).toBe(true);
    expect(days.every((b) => b.units === null || b.coverage > 0)).toBe(true);
    expect((await usage.connectionUsage(neighbour.id, HOME)).ok).toBe(false);
  });

  it("uses the configured missing-reading threshold", async () => {
    const ctx = createTestContext();
    const strict = createUsageService({ repos: ctx.repos, missingReadingThresholdDays: 5, now: () => new Date("2026-12-01T12:00:00Z") });
    const lax = createUsageService({ repos: ctx.repos, missingReadingThresholdDays: 60, now: () => new Date("2026-12-01T12:00:00Z") });
    const a = await strict.connectionUsage(demo.id, HOME);
    const b = await lax.connectionUsage(demo.id, HOME);
    expect(a.ok && b.ok && a.value.missing.length > b.value.missing.length).toBe(true);
  });
});
