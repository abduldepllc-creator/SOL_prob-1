"use client";

import { AlertTriangle, Loader2, Replace, Save } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { METERING_MODES, registersForMeteringMode, type MeterRegisterKind, type MeteringMode } from "@/domain/connections/types";
import { idleFormState, type FormState } from "@/lib/forms";
import { METERING_MODE_LABELS } from "@/modules/connections/labels";
import type { FieldErrors } from "@/types/result";

import { RegisterInputs } from "./register-inputs";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/** Shared submit handling: keeps the typed values when the server returns errors. */
function useMeterForm(action: Action) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(action, idleFormState);
  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      if (state.redirectTo) router.push(state.redirectTo);
    }
  }, [state, router]);
  const errors: FieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const message = state.status === "error" ? state.message : null;
  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    startTransition(() => formAction(data));
  }
  return { formRef, pending, errors, message, onSubmit, error: (key: string) => errors[key]?.[0] };
}

export function ReplaceMeterForm({
  action,
  oldMeter,
  today,
  now,
  cancelHref,
}: {
  action: Action;
  oldMeter: { id: string; label: string; registers: readonly MeterRegisterKind[]; meteringMode: MeteringMode; multiplier: string };
  /** "YYYY-MM-DD" and "YYYY-MM-DDTHH:mm" in Pakistan time. */
  today: string;
  now: string;
  cancelHref: string;
}) {
  const fid = useFieldIds();
  const { formRef, pending, errors, message, onSubmit, error } = useMeterForm(action);
  const [mode, setMode] = useState<MeteringMode>(oldMeter.meteringMode);

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-8" aria-label="Replace meter">
      {message ? <FormAlert message={message} /> : null}
      <input type="hidden" name="oldMeterId" value={oldMeter.id} />

      <FormField id={fid("replacedOn")} label="Date the meter was replaced" error={error("replacedOn")}>
        <Input {...fieldA11y(fid("replacedOn"), error("replacedOn"))} type="date" name="replacedOn" max={today} defaultValue={today} required className="w-full sm:w-52" />
      </FormField>

      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-semibold">Old meter — final reading</legend>
        <p className="text-sm text-muted-foreground">
          {oldMeter.label}. The last value it showed before it was removed (often printed on the replacement slip or your next bill).
        </p>
        <FormField id={fid("closingReadAt")} label="When was it read?" error={error("closingReadAt")}>
          <Input {...fieldA11y(fid("closingReadAt"), error("closingReadAt"))} type="datetime-local" name="closingReadAt" max={now} required className="w-full sm:w-64" />
        </FormField>
        <RegisterInputs fid={(n) => fid(`closing-${n}`)} registers={oldMeter.registers} prefix="closing" errorPrefix="closingValues" errors={errors} legend="Final reading (kWh)" />
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-semibold">New meter</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField id={fid("serialNumber")} label="Serial number" optional error={error("serialNumber")}>
            <Input {...fieldA11y(fid("serialNumber"), error("serialNumber"))} name="serialNumber" maxLength={40} autoComplete="off" />
          </FormField>
          <FormField id={fid("meteringMode")} label="Metering mode" error={error("meteringMode")}>
            <NativeSelect
              {...fieldA11y(fid("meteringMode"), error("meteringMode"))}
              name="meteringMode"
              value={mode}
              onChange={(e) => setMode(e.target.value as MeteringMode)}
            >
              {METERING_MODES.map((m) => (
                <option key={m} value={m}>
                  {METERING_MODE_LABELS[m]}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={fid("multiplier")} label="Multiplier" hint="1 for most homes. Shown on the bill as MF." error={error("multiplier")}>
            <Input {...fieldA11y(fid("multiplier"), error("multiplier"), true)} name="multiplier" inputMode="decimal" defaultValue={oldMeter.multiplier} className="numeric w-32" />
          </FormField>
        </div>
        <FormField id={fid("openingReadAt")} label="When was the new meter first read?" hint="Usually the day it was installed." error={error("openingReadAt")}>
          <Input {...fieldA11y(fid("openingReadAt"), error("openingReadAt"), true)} type="datetime-local" name="openingReadAt" max={now} required className="w-full sm:w-64" />
        </FormField>
        <RegisterInputs
          key={mode}
          fid={(n) => fid(`opening-${n}`)}
          registers={registersForMeteringMode(mode)}
          prefix="opening"
          errorPrefix="openingValues"
          errors={errors}
          legend="Opening reading (kWh)"
        />
      </fieldset>

      <FormField id={fid("notes")} label="Notes" optional error={error("notes")}>
        <Textarea {...fieldA11y(fid("notes"), error("notes"))} name="notes" rows={2} maxLength={500} />
      </FormField>

      <p className="text-sm text-muted-foreground">
        Both readings and the new meter are saved together, or not at all. Units are never calculated across the two meters.
      </p>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Replace data-icon="inline-start" />}
          Replace meter
        </Button>
        <Button asChild variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}

export function CorrectMeterSettingForm({
  action,
  meter,
  cancelHref,
}: {
  action: Action;
  meter: { id: string; label: string; meteringMode: MeteringMode; multiplier: string };
  cancelHref: string;
}) {
  const fid = useFieldIds();
  const { formRef, pending, message, onSubmit, error } = useMeterForm(action);
  const [setting, setSetting] = useState<"multiplier" | "metering_mode">("multiplier");

  return (
    <form ref={formRef} onSubmit={onSubmit} noValidate className="space-y-6" aria-label="Correct meter settings">
      {message ? <FormAlert message={message} /> : null}
      <input type="hidden" name="meterId" value={meter.id} />

      <div role="note" className="flex gap-3 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <div className="space-y-1">
          <p className="font-semibold">Only use this to fix a setting that was entered wrongly.</p>
          <p>
            All past usage for {meter.label} will be recalculated with the new value. If the electricity company
            physically changed your meter, use{" "}
            <Link href={cancelHref.replace(/\/?$/, "") + "/meter/replace"} className="font-medium underline">
              Replace meter
            </Link>{" "}
            instead, so your history stays correct.
          </p>
        </div>
      </div>

      <FormField id={fid("setting")} label="Setting to correct" error={error("setting")}>
        <NativeSelect
          {...fieldA11y(fid("setting"), error("setting"))}
          name="setting"
          value={setting}
          onChange={(e) => setSetting(e.target.value as typeof setting)}
          className="sm:w-72"
        >
          <option value="multiplier">Multiplier (currently {meter.multiplier})</option>
          <option value="metering_mode">Metering mode (currently {METERING_MODE_LABELS[meter.meteringMode]})</option>
        </NativeSelect>
      </FormField>

      {setting === "multiplier" ? (
        <FormField id={fid("newValue")} label="Correct multiplier" error={error("newValue")}>
          <Input {...fieldA11y(fid("newValue"), error("newValue"))} key="m" name="newValue" inputMode="decimal" className="numeric w-32" required />
        </FormField>
      ) : (
        <FormField
          id={fid("newValue")}
          label="Correct metering mode"
          hint="Existing readings that do not match the new mode will block this correction."
          error={error("newValue")}
        >
          <NativeSelect {...fieldA11y(fid("newValue"), error("newValue"), true)} key="mode" name="newValue" defaultValue="" className="sm:w-72" required>
            <option value="" disabled>
              Select…
            </option>
            {METERING_MODES.filter((m) => m !== meter.meteringMode).map((m) => (
              <option key={m} value={m}>
                {METERING_MODE_LABELS[m]}
              </option>
            ))}
          </NativeSelect>
        </FormField>
      )}

      <FormField id={fid("reason")} label="What was wrong?" error={error("reason")}>
        <Textarea {...fieldA11y(fid("reason"), error("reason"))} name="reason" rows={2} maxLength={300} required placeholder="e.g. I entered 1 but my bill shows MF 40" />
      </FormField>

      <div className="space-y-1.5">
        <label htmlFor={fid("confirmed")} className="flex items-start gap-2.5 text-sm">
          <input
            id={fid("confirmed")}
            type="checkbox"
            name="confirmed"
            className="mt-0.5 size-4 accent-primary"
            aria-invalid={error("confirmed") ? true : undefined}
            aria-describedby={error("confirmed") ? `${fid("confirmed")}-error` : undefined}
            required
          />
          I understand that past usage for this meter will be recalculated. The old and new value and today&apos;s date are recorded.
        </label>
        {error("confirmed") ? (
          <p id={`${fid("confirmed")}-error`} className="text-[0.8125rem] font-medium text-destructive" role="alert">
            {error("confirmed")}
          </p>
        ) : null}
      </div>

      <div className="flex flex-wrap gap-3">
        <Button type="submit" variant="destructive" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Save data-icon="inline-start" />}
          Save correction
        </Button>
        <Button asChild variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
