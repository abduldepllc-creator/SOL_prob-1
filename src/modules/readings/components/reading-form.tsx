"use client";

import { AlertTriangle, Loader2, Save } from "lucide-react";
import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { MeterRegisterKind } from "@/domain/connections/types";
import { PhotoInput } from "@/modules/documents/components/photo-input";
import type { FieldErrors } from "@/types/result";

import { submitReadingAction, type ReadingFormState } from "../actions";
import { RegisterInputs } from "./register-inputs";

const REGISTER_NAMES: Record<MeterRegisterKind, string> = {
  total: "total",
  peak: "peak",
  off_peak: "off-peak",
  import: "import",
  export: "export",
};

export interface ReadingFormMeter {
  id: string;
  label: string;
  registers: readonly MeterRegisterKind[];
}

/**
 * Add a meter reading, or (with `correcting`) record a correction that
 * supersedes an earlier one. The original reading is never changed.
 *
 * Submitting does not reset the form on errors, so a value that needs
 * attention stays in place while the user decides what happened.
 */
export function ReadingForm({
  connectionId,
  meter,
  defaultReadAt,
  maxReadAt,
  correcting,
  onDone,
}: {
  connectionId: string;
  meter: ReadingFormMeter;
  /** "YYYY-MM-DDTHH:mm" in Pakistan time. */
  defaultReadAt: string;
  maxReadAt: string;
  correcting?: { id: string; readAt: string; values: Partial<Record<MeterRegisterKind, string>> };
  onDone?: () => void;
}) {
  const fid = useFieldIds();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, setState] = useState<ReadingFormState>({ status: "idle" });
  const [pending, startTransition] = useTransition();
  const [rollover, setRollover] = useState<MeterRegisterKind[]>([]);
  const [resolutionDismissed, setResolutionDismissed] = useState(false);
  const [formKey, setFormKey] = useState(0);

  const errors: FieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const formMessage = state.status === "error" ? state.message : null;
  const error = (key: string) => errors[key]?.[0];
  const resolution = state.status === "needs_resolution" && !resolutionDismissed ? state : null;

  function send(extra?: Record<string, string>) {
    if (!formRef.current) return;
    const data = new FormData(formRef.current);
    for (const [key, value] of Object.entries(extra ?? {})) data.set(key, value);
    startTransition(async () => {
      const result = await submitReadingAction(state, data);
      setState(result);
      if (result.status === "needs_resolution") setResolutionDismissed(false);
      if (result.status === "success") {
        toast.success(result.message);
        setRollover([]);
        setFormKey((k) => k + 1);
        onDone?.();
      }
    });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send();
  }

  function chooseTypo() {
    setResolutionDismissed(true);
    const first = resolution?.lowerThanPrevious[0] ?? meter.registers[0];
    const input = document.getElementById(fid(`value_${first}`)) as HTMLInputElement | null;
    input?.focus();
    input?.select();
  }

  function chooseRollover() {
    setRollover(resolution?.lowerThanPrevious ?? []);
    setResolutionDismissed(true);
    setTimeout(() => document.getElementById(fid(`dialDigits_${resolution?.lowerThanPrevious[0]}`))?.focus(), 0);
  }

  const readAtId = fid("readAt");
  const notesId = fid("notes");
  const reasonId = fid("correctionReason");
  const photoId = fid("photo");

  return (
    <form key={formKey} ref={formRef} onSubmit={onSubmit} noValidate className="space-y-6" aria-label={correcting ? "Correct reading" : "Add reading"}>
      {formMessage ? <FormAlert message={formMessage} /> : null}
      <input type="hidden" name="connectionId" value={connectionId} />
      <input type="hidden" name="meterId" value={meter.id} />
      {correcting ? <input type="hidden" name="supersedesId" value={correcting.id} /> : null}

      <FormField id={readAtId} label="Date and time of the reading" hint="Pakistan time. It cannot be in the future." error={error("readAt")}>
        <Input
          {...fieldA11y(readAtId, error("readAt"), true)}
          type="datetime-local"
          name="readAt"
          defaultValue={correcting?.readAt ?? defaultReadAt}
          max={maxReadAt}
          required
          className="w-full sm:w-64"
        />
      </FormField>

      <RegisterInputs fid={fid} registers={meter.registers} errors={errors} rolloverFor={rollover} defaults={correcting?.values} />

      {resolution ? (
        <div role="alert" className="space-y-3 rounded-xl border border-warning/40 bg-warning-soft p-4">
          <p className="flex items-start gap-2 text-sm font-semibold">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>
              The {resolution.lowerThanPrevious.map((r) => REGISTER_NAMES[r]).join(" and ")} value is lower than the
              previous reading. Meter readings normally only go up. What happened?
            </span>
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <Button type="button" variant="outline" size="sm" onClick={chooseTypo}>
              I made a typo
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href={`/connections/${connectionId}/meter/replace`}>The meter was replaced</Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={chooseRollover}>
              The dial rolled over to zero
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => send({ saveAsUnconfirmed: "true" })} disabled={pending}>
              I&apos;m not sure — save as unconfirmed
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            An unconfirmed reading is kept in your history but not used in calculations until you confirm or correct it.
          </p>
        </div>
      ) : null}

      {correcting ? (
        <FormField id={reasonId} label="Why are you correcting it?" error={error("correctionReason")}>
          <Textarea
            {...fieldA11y(reasonId, error("correctionReason"))}
            name="correctionReason"
            rows={2}
            maxLength={300}
            required
            placeholder="e.g. I typed 12435 instead of 12345"
          />
        </FormField>
      ) : null}

      <FormField id={photoId} label="Photo of the meter" optional hint="Helps you check the value later. Location data is removed.">
        <PhotoInput id={photoId} connectionId={connectionId} describedBy={`${photoId}-hint`} />
      </FormField>

      <FormField id={notesId} label="Notes" optional error={error("notes")}>
        <Textarea {...fieldA11y(notesId, error("notes"))} name="notes" rows={2} maxLength={500} />
      </FormField>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Save data-icon="inline-start" />}
          {correcting ? "Save correction" : "Save reading"}
        </Button>
      </div>
    </form>
  );
}
