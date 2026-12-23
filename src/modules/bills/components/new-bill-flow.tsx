"use client";

import { Camera, FileText, FileUp, Keyboard, Loader2, ShieldAlert, ShieldCheck, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { FormField } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { parseBillText } from "@/domain/bills/ocr/parse";
import { discardUploadAction } from "@/modules/documents/actions";
import { BILL_ACCEPT, uploadDocument } from "@/modules/documents/upload-client";
import type { ReferenceCheckView } from "@/services/bill-service";

import { checkReferenceAction } from "../actions";
import { emptyBillValues, reviewFromExtraction, type BillFormValues, type ReviewState } from "../form-model";
import type { DocumentReadError, ReadProgress } from "../ocr/read-document";
import { BillForm, type BillFormConnection, type BillFormTariff } from "./bill-form";

export interface NewBillConnection extends BillFormConnection {
  providerCode: string | null;
}

type Step =
  | { kind: "choose" }
  | { kind: "working"; label: string; progress: number | null }
  | { kind: "review"; review: ReviewState; meta: ExtractionMeta; detectedReference: string | null; parserName: string }
  | { kind: "manual"; failed: string | null };

interface ExtractionMeta {
  engine: "pdf_text" | "tesseract";
  parserId: string;
  pageCount: number;
  durationMs: number | null;
  fieldConfidence: ReviewState["confidence"];
}

const FAILURE_TEXT: Record<DocumentReadError["reason"], string> = {
  unsupported: "This file type can't be read automatically.",
  assets_missing: "The bill reader could not be loaded.",
  no_text: "No readable text was found — the photo may be blurred, dark or at an angle.",
  failed: "We couldn't read this bill.",
};

const STAGE_TEXT: Record<ReadProgress["stage"], string> = {
  loading: "Loading the bill reader (first time can take a moment)…",
  reading_pdf: "Reading the PDF…",
  rendering: "Preparing pages…",
  ocr: "Reading the text on your bill…",
};

export function NewBillFlow({
  connections,
  tariffs,
  initialConnectionId,
}: {
  connections: NewBillConnection[];
  tariffs: BillFormTariff[];
  initialConnectionId: string;
}) {
  const fid = useFieldIds();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [connectionId, setConnectionId] = useState(initialConnectionId);
  const [step, setStep] = useState<Step>({ kind: "choose" });
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [previews, setPreviews] = useState<string[]>([]);
  const [isPdf, setIsPdf] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reference, setReference] = useState<ReferenceCheckView | null>(null);
  const previewsRef = useRef<string[]>([]);

  const connection = connections.find((c) => c.id === connectionId);
  const base: BillFormValues = emptyBillValues(connectionId, connection?.tariffCategoryId ?? "");

  useEffect(() => {
    previewsRef.current = previews;
  }, [previews]);
  useEffect(
    () => () => {
      for (const url of previewsRef.current) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    },
    [],
  );

  async function handleFile(file: File | undefined) {
    if (!file || !connection) return;
    setError(null);
    setReference(null);
    setStep({ kind: "working", label: "Uploading securely…", progress: null });
    const uploaded = await uploadDocument(file, { purpose: "bill", connectionId: connection.id });
    if (fileRef.current) fileRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
    if (!uploaded.ok) {
      setError(uploaded.error);
      setStep({ kind: "choose" });
      return;
    }
    setDocumentId(uploaded.document.id);
    const pdf = uploaded.document.mimeType === "application/pdf";
    setIsPdf(pdf);

    setStep({ kind: "working", label: STAGE_TEXT.loading, progress: null });
    try {
      // Loaded only now: the OCR and PDF libraries are large.
      const { readBillDocument } = await import("../ocr/read-document");
      const text = await readBillDocument(file, (p) => setStep({ kind: "working", label: STAGE_TEXT[p.stage], progress: p.progress }));
      setPreviews(text.previews);
      const extraction = parseBillText(text.lines, { providerCode: connection.providerCode });
      // text.lines is not kept anywhere after this point.
      const review = reviewFromExtraction(extraction, base);
      const detected = extraction.referenceNumber.value;
      setStep({
        kind: "review",
        review,
        detectedReference: detected,
        parserName: extraction.parserId,
        meta: { engine: text.engine, parserId: extraction.parserId, pageCount: text.pageCount, durationMs: text.durationMs, fieldConfidence: review.confidence },
      });
      checkReferenceAction(connection.id, detected).then(setReference, () => setReference(null));
    } catch (e) {
      const reason = (e as DocumentReadError)?.reason;
      if (!pdf) setPreviews([URL.createObjectURL(file)]);
      setStep({ kind: "manual", failed: `${FAILURE_TEXT[reason] ?? FAILURE_TEXT.failed} Your file has been kept — please enter the details below.` });
    }
  }

  async function removeFile() {
    if (documentId) await discardUploadAction(documentId);
    for (const url of previews) if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    setDocumentId(null);
    setPreviews([]);
    setReference(null);
    setStep({ kind: "choose" });
  }

  if (step.kind === "choose") {
    return (
      <div className="space-y-6">
        {connections.length > 1 ? (
          <FormField id={fid("connection")} label="Which connection is this bill for?" className="max-w-sm">
            <NativeSelect id={fid("connection")} value={connectionId} onChange={(e) => setConnectionId(e.target.value)}>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nickname}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-lg border border-destructive/25 bg-destructive/5 px-3.5 py-2.5 text-sm font-medium text-destructive">
            {error}
          </p>
        ) : null}
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <FileUp className="size-4" aria-hidden="true" /> Upload a bill
              </CardTitle>
              <CardDescription>
                A photo (JPG, PNG, WebP) or PDF, up to 10 MB. It is read on this device; you check every value before
                anything is saved.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-2">
              <input
                ref={fileRef}
                type="file"
                accept={BILL_ACCEPT}
                className="sr-only"
                id={fid("bill-file")}
                tabIndex={-1}
                aria-hidden="true"
                data-testid="bill-file-input"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <input
                ref={cameraRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => handleFile(e.target.files?.[0])}
              />
              <Button type="button" onClick={() => fileRef.current?.click()}>
                <FileText data-icon="inline-start" /> Choose file
              </Button>
              <Button type="button" variant="outline" className="sm:hidden" onClick={() => cameraRef.current?.click()}>
                <Camera data-icon="inline-start" /> Take photo
              </Button>
            </CardContent>
          </Card>
          <Card className="shadow-card">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base font-semibold">
                <Keyboard className="size-4" aria-hidden="true" /> Enter manually
              </CardTitle>
              <CardDescription>Type the values from your paper or online bill. No file needed.</CardDescription>
            </CardHeader>
            <CardContent>
              <Button type="button" variant="outline" onClick={() => setStep({ kind: "manual", failed: null })}>
                Enter bill details
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (step.kind === "working") {
    return (
      <Card className="shadow-card" aria-busy="true">
        <CardContent className="flex flex-col items-center gap-3 py-12 text-center">
          <Loader2 className="size-6 animate-spin text-primary" aria-hidden="true" />
          <p className="text-sm font-medium" role="status" aria-live="polite">
            {step.label}
          </p>
          {step.progress !== null ? (
            <div className="h-1.5 w-56 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(step.progress * 100)}>
              <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(step.progress * 100)}%` }} />
            </div>
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={() => setStep({ kind: "manual", failed: null })}>
            Skip and enter manually
          </Button>
        </CardContent>
      </Card>
    );
  }

  const documentPanel = documentId ? (
    <aside className="space-y-3 lg:sticky lg:top-20 lg:self-start" aria-label="Your bill">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">Your bill</h2>
        <Button type="button" variant="ghost" size="sm" onClick={removeFile}>
          <Trash2 data-icon="inline-start" /> Remove file
        </Button>
      </div>
      {previews.length ? (
        <div className="max-h-[75dvh] space-y-3 overflow-auto rounded-xl border bg-muted/30 p-2">
          {previews.map((src, i) => (
            // eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own file
            <img key={src} src={src} alt={`Bill page ${i + 1}`} className="w-full rounded-md bg-white" />
          ))}
        </div>
      ) : (
        <p className="rounded-xl border bg-muted/30 p-4 text-sm text-muted-foreground">
          {isPdf ? "PDF attached. Open it after saving from the bill page." : "File attached."}
        </p>
      )}
    </aside>
  ) : null;

  const tested = step.kind === "review" ? false : null;

  return (
    <div className={documentPanel ? "grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : "space-y-6"}>
      {documentPanel}
      <div className="space-y-4">
        {step.kind === "manual" && step.failed ? (
          <p role="alert" className="rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm font-medium">
            {step.failed}
          </p>
        ) : null}
        {step.kind === "review" ? (
          <div role="status" className="space-y-1 rounded-xl border bg-secondary/40 p-4 text-sm">
            <p className="font-semibold">Check every value against your bill before saving.</p>
            <p className="text-muted-foreground">
              {tested === false
                ? "Automatic reading of this bill layout has not been verified on real bills yet, so values may be wrong or missing."
                : null}{" "}
              Highlighted fields were hard to read or not found.
            </p>
          </div>
        ) : null}
        {reference && reference.result === "mismatch" ? (
          <p role="alert" className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              The reference number on this document ({reference.detectedMasked}) doesn&apos;t match this connection (
              {reference.connectionMasked}). Make sure you chose the right connection, or that the number was read correctly.
            </span>
          </p>
        ) : reference && reference.result === "match" ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <ShieldCheck className="size-4" aria-hidden="true" /> Reference number matches this connection ({reference.connectionMasked}).
          </p>
        ) : null}
        <Card className="shadow-card">
          <CardContent className="py-6 sm:px-6">
            <BillForm
              key={step.kind}
              mode="create"
              connections={connections}
              tariffs={tariffs}
              initialValues={step.kind === "review" ? step.review.values : base}
              review={step.kind === "review" ? step.review : undefined}
              documentId={documentId}
              extractionMeta={step.kind === "review" ? step.meta : undefined}
              detectedReference={step.kind === "review" ? step.detectedReference : null}
              connectionFixed={documentId !== null}
              cancelHref="/bills"
            />
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
