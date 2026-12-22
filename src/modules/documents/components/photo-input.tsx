"use client";

import { Camera, ImageUp, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";

import { discardUploadAction } from "../actions";
import { PHOTO_ACCEPT, uploadDocument } from "../upload-client";

/**
 * Optional meter photo. On phones "Take photo" opens the rear camera
 * (capture="environment"); "Choose photo" picks an existing image. The photo
 * is uploaded right away (location data is removed on the server) and its id
 * is submitted with the form in a hidden input.
 */
export function PhotoInput({
  id,
  connectionId,
  name = "photoDocumentId",
  describedBy,
}: {
  id: string;
  connectionId: string;
  name?: string;
  describedBy?: string;
}) {
  const cameraRef = useRef<HTMLInputElement>(null);
  const pickerRef = useRef<HTMLInputElement>(null);
  const [documentId, setDocumentId] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  async function handle(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    const result = await uploadDocument(file, { purpose: "meter_photo", connectionId });
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setDocumentId(result.document.id);
    setPreview(URL.createObjectURL(file));
  }

  async function remove() {
    if (documentId) await discardUploadAction(documentId);
    setDocumentId("");
    setPreview(null);
    if (cameraRef.current) cameraRef.current.value = "";
    if (pickerRef.current) pickerRef.current.value = "";
  }

  return (
    <div className="space-y-2" id={id} aria-describedby={describedBy}>
      <input type="hidden" name={name} value={documentId} />
      <input
        ref={cameraRef}
        type="file"
        accept={PHOTO_ACCEPT}
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => handle(e.target.files?.[0])}
      />
      <input
        ref={pickerRef}
        type="file"
        accept={PHOTO_ACCEPT}
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        data-testid="photo-file-input"
        onChange={(e) => handle(e.target.files?.[0])}
      />
      {preview ? (
        <div className="flex items-center gap-3 rounded-lg border p-2">
          {/* eslint-disable-next-line @next/next/no-img-element -- local preview of the user's own file */}
          <img src={preview} alt="Meter photo to be saved with this reading" className="size-16 rounded-md object-cover" />
          <p className="flex-1 text-sm text-muted-foreground">Photo attached. Location data was removed.</p>
          <Button type="button" variant="ghost" size="sm" onClick={remove} aria-label="Remove photo">
            <X aria-hidden="true" /> Remove
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => cameraRef.current?.click()} className="sm:hidden">
            <Camera data-icon="inline-start" /> Take photo
          </Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => pickerRef.current?.click()}>
            {busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <ImageUp data-icon="inline-start" />}
            {busy ? "Uploading…" : "Choose photo"}
          </Button>
        </div>
      )}
      {error ? (
        <p className="text-[0.8125rem] font-medium text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
