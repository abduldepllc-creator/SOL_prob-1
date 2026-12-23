"use client";

import { Loader2, Lock, Save } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { NativeSelect } from "@/components/forms/native-select";
import { METER_TYPES, METERING_MODES, RESIDENTIAL_STATUSES, type ConnectionStatus, type ResidentialStatus } from "@/domain/connections/types";
import type { Provider, TariffCategory } from "@/domain/providers/types";
import { idleFormState, type FormState } from "@/lib/forms";
import { validate } from "@/lib/validation";
import { createConnectionSchema, updateConnectionSchema } from "@/lib/validation/connection-schemas";
import type { FieldErrors } from "@/types/result";

import { METER_TYPE_LABELS, METERING_MODE_LABELS, RESIDENTIAL_STATUS_LABELS } from "../labels";

export interface ConnectionFormValues {
  nickname: string;
  providerId: string;
  tariffCategoryId: string;
  referenceNumber: string;
  meterType: string;
  meteringMode: string;
  sanctionedLoadKw: string;
  meterMultiplier: string;
  status: ConnectionStatus;
  /** "" = not confirmed. */
  residentialStatus: "" | ResidentialStatus;
  isPrepaid: "yes" | "no";
  hasNetMetering: "yes" | "no";
}

export const EMPTY_CONNECTION_VALUES: ConnectionFormValues = {
  nickname: "",
  providerId: "",
  tariffCategoryId: "",
  referenceNumber: "",
  meterType: "single_phase",
  meteringMode: "standard",
  sanctionedLoadKw: "",
  meterMultiplier: "1",
  status: "active",
  residentialStatus: "",
  isPrepaid: "no",
  hasNetMetering: "no",
};

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

const SECTOR_LABELS: Record<TariffCategory["sector"], string> = {
  residential: "Residential",
  commercial: "Commercial",
  general_services: "General services",
  industrial: "Industrial",
  agricultural: "Agricultural",
  other: "Other",
};

export function ConnectionForm({
  mode,
  action,
  providers,
  tariffCategories,
  initialValues = EMPTY_CONNECTION_VALUES,
  maskedReferenceNumber,
  cancelHref,
  meterSettingsLockedFor,
  residentialStatusHint,
}: {
  mode: "create" | "edit";
  action: Action;
  providers: Provider[];
  tariffCategories: TariffCategory[];
  initialValues?: ConnectionFormValues;
  maskedReferenceNumber?: string;
  cancelHref: string;
  /** Connection id when the active meter already has readings: mode and multiplier are then read-only here. */
  meterSettingsLockedFor?: string;
  /** Unconfirmed status carried over from a retired sub-category, shown until the user confirms one. */
  residentialStatusHint?: ResidentialStatus | null;
}) {
  const locked = Boolean(meterSettingsLockedFor);
  const router = useRouter();
  const fid = useFieldIds();
  const [state, formAction, pending] = useActionState(action, idleFormState);
  const [values, setValues] = useState<ConnectionFormValues>(initialValues);
  const [clientErrors, setClientErrors] = useState<FieldErrors | null>(null);

  useEffect(() => {
    if (state.status === "success") {
      toast.success(state.message);
      if (state.redirectTo) router.push(state.redirectTo);
    }
  }, [state, router]);

  const errors: FieldErrors = clientErrors ?? (state.status === "error" ? (state.fieldErrors ?? {}) : {});
  // Field-level problems are shown next to the fields; the banner is for form-wide errors.
  const formMessage =
    state.status === "error" && !clientErrors && !state.fieldErrors ? state.message : null;
  const set = <K extends keyof ConnectionFormValues>(key: K, value: ConnectionFormValues[K]) =>
    setValues((v) => ({ ...v, [key]: value }));
  const error = (key: keyof ConnectionFormValues) => errors[key]?.[0];

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const schema = mode === "create" ? createConnectionSchema : updateConnectionSchema;
    const result = validate(schema, values);
    if (!result.ok) {
      event.preventDefault();
      setClientErrors(result.error.fieldErrors ?? {});
      const first = Object.keys(result.error.fieldErrors ?? {})[0];
      if (first) document.getElementById(fid(first))?.focus();
      return;
    }
    setClientErrors(null);
  }

  const categoriesBySector = Object.entries(
    tariffCategories.reduce<Record<string, TariffCategory[]>>((groups, c) => {
      (groups[c.sector] ??= []).push(c);
      return groups;
    }, {}),
  ) as [TariffCategory["sector"], TariffCategory[]][];
  const selectedCategory = tariffCategories.find((c) => c.id === values.tariffCategoryId);

  return (
    <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-8">
      {formMessage ? <FormAlert message={formMessage} /> : null}

      {/* Hidden inputs carry the values of the custom select/switch controls. */}
      <input type="hidden" name="providerId" value={values.providerId} />
      <input type="hidden" name="tariffCategoryId" value={values.tariffCategoryId} />
      <input type="hidden" name="meterType" value={values.meterType} />
      <input type="hidden" name="meteringMode" value={values.meteringMode} />
      <input type="hidden" name="status" value={values.status} />

      <fieldset className="space-y-5">
        <legend className="mb-4 text-sm font-semibold text-ink">Connection</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField id={fid("nickname")} label="Nickname" hint='A name you will recognise, e.g. "Home" or "Shop".' error={error("nickname")}>
            <Input
              {...fieldA11y(fid("nickname"), error("nickname"), true)}
              name="nickname"
              maxLength={60}
              autoComplete="off"
              value={values.nickname}
              onChange={(e) => set("nickname", e.target.value)}
            />
          </FormField>

          <FormField id={fid("providerId")} label="Electricity provider" error={error("providerId")}>
            <Select value={values.providerId} onValueChange={(v) => set("providerId", v)}>
              <SelectTrigger {...fieldA11y(fid("providerId"), error("providerId"))} className="w-full">
                <SelectValue placeholder="Select provider" />
              </SelectTrigger>
              <SelectContent>
                {providers.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    <span className="font-semibold">{p.code}</span>
                    <span className="text-muted-foreground"> · {p.name}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField
            id={fid("referenceNumber")}
            label="Reference / consumer number"
            optional={mode === "edit"}
            className="sm:col-span-2"
            hint={
              mode === "edit" ? (
                <>
                  Currently <span className="font-mono">{maskedReferenceNumber}</span>. Leave blank to keep it, or
                  enter a new number to replace it.
                </>
              ) : (
                "As printed on your bill. Stored encrypted and only ever shown masked."
              )
            }
            error={error("referenceNumber")}
          >
            <div className="relative">
              <Lock className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <Input
                {...fieldA11y(fid("referenceNumber"), error("referenceNumber"), true)}
                name="referenceNumber"
                autoComplete="off"
                spellCheck={false}
                inputMode="text"
                placeholder={mode === "edit" ? "Leave blank to keep current number" : "e.g. 12 34567 1234567"}
                className="ps-9 font-mono"
                value={values.referenceNumber}
                onChange={(e) => set("referenceNumber", e.target.value)}
              />
            </div>
          </FormField>
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="mb-4 text-sm font-semibold text-ink">Tariff and meter</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            id={fid("tariffCategoryId")}
            label="Tariff category"
            className="sm:col-span-2"
            hint={selectedCategory?.description ?? "Choose the category shown on your bill."}
            error={error("tariffCategoryId")}
          >
            <Select value={values.tariffCategoryId} onValueChange={(v) => set("tariffCategoryId", v)}>
              <SelectTrigger {...fieldA11y(fid("tariffCategoryId"), error("tariffCategoryId"), true)} className="w-full">
                <SelectValue placeholder="Select tariff category" />
              </SelectTrigger>
              <SelectContent>
                {categoriesBySector.map(([sector, categories]) => (
                  <SelectGroup key={sector}>
                    <SelectLabel>{SECTOR_LABELS[sector]}</SelectLabel>
                    {categories.map((c) => (
                      <SelectItem key={c.id} value={c.id}>
                        {c.name}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField id={fid("meterType")} label="Meter type" error={error("meterType")}>
            <Select value={values.meterType} onValueChange={(v) => set("meterType", v)}>
              <SelectTrigger {...fieldA11y(fid("meterType"), error("meterType"))} className="w-full">
                <SelectValue placeholder="Select meter type" />
              </SelectTrigger>
              <SelectContent>
                {METER_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {METER_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField
            id={fid("meteringMode")}
            label="Metering"
            hint={
              locked
                ? "Locked because this meter has readings."
                : values.meteringMode === "time_of_use"
                  ? "Readings record separate peak and off-peak values."
                  : "Choose time of use if your bill shows separate peak and off-peak readings."
            }
            error={error("meteringMode")}
          >
            <Select disabled={locked} value={values.meteringMode} onValueChange={(v) => set("meteringMode", v)}>
              <SelectTrigger {...fieldA11y(fid("meteringMode"), error("meteringMode"), true)} className="w-full">
                <SelectValue placeholder="Select metering" />
              </SelectTrigger>
              <SelectContent>
                {METERING_MODES.map((m) => (
                  <SelectItem key={m} value={m}>
                    {METERING_MODE_LABELS[m]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>

          <FormField id={fid("sanctionedLoadKw")} label="Sanctioned load (kW)" optional hint="Shown on your bill, e.g. 5." error={error("sanctionedLoadKw")}>
            <Input
              {...fieldA11y(fid("sanctionedLoadKw"), error("sanctionedLoadKw"), true)}
              name="sanctionedLoadKw"
              inputMode="decimal"
              autoComplete="off"
              className="numeric"
              value={values.sanctionedLoadKw}
              onChange={(e) => set("sanctionedLoadKw", e.target.value)}
            />
          </FormField>

          <FormField id={fid("meterMultiplier")} label="Meter multiplier" optional hint="Usually 1. Only change it if your bill shows a multiplying factor." error={error("meterMultiplier")}>
            <Input
              {...fieldA11y(fid("meterMultiplier"), error("meterMultiplier"), true)}
              name="meterMultiplier"
              inputMode="decimal"
              autoComplete="off"
              className="numeric"
              readOnly={locked}
              aria-readonly={locked || undefined}
              value={values.meterMultiplier}
              onChange={(e) => set("meterMultiplier", e.target.value)}
            />
          </FormField>
        </div>
        {meterSettingsLockedFor ? (
          <div className="flex gap-3 rounded-xl border bg-muted/40 p-4 text-sm" role="note">
            <Lock className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <div className="space-y-1.5">
              <p className="font-medium text-foreground">Metering mode and multiplier are locked</p>
              <p className="text-muted-foreground">
                This meter already has readings. Changing these values here would silently change all past usage, so
                they can only change in one of two ways:
              </p>
              <ul className="list-disc space-y-1 ps-5 text-muted-foreground">
                <li>
                  The physical meter was changed:{" "}
                  <Link className="font-medium text-primary hover:underline" href={`/connections/${meterSettingsLockedFor}/meter/replace`}>
                    replace the meter
                  </Link>
                  .
                </li>
                <li>
                  The value was entered wrongly:{" "}
                  <Link className="font-medium text-primary hover:underline" href={`/connections/${meterSettingsLockedFor}/meter/correct`}>
                    correct meter settings
                  </Link>{" "}
                  (recorded, and usage is recalculated).
                </li>
              </ul>
            </div>
          </div>
        ) : null}
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="mb-1 text-sm font-semibold text-ink">Tariff details</legend>
        <p className="text-sm text-muted-foreground">
          Copy these from your bill. Cost estimates are only shown when they are confirmed here.
        </p>
        <div className="grid gap-5 sm:grid-cols-2">
          {selectedCategory?.sector === "residential" ? (
            <FormField
              id={fid("residentialStatus")}
              label="Residential status on your bill"
              hint={
                residentialStatusHint && !values.residentialStatus
                  ? `Your earlier category suggested "${RESIDENTIAL_STATUS_LABELS[residentialStatusHint]}". Check your latest bill and confirm.`
                  : "Lifeline, protected or unprotected, as printed on your latest bill."
              }
              error={error("residentialStatus")}
            >
              <NativeSelect
                {...fieldA11y(fid("residentialStatus"), error("residentialStatus"), true)}
                name="residentialStatus"
                value={values.residentialStatus}
                onChange={(e) => set("residentialStatus", e.target.value as ConnectionFormValues["residentialStatus"])}
              >
                <option value="">Not confirmed yet</option>
                {RESIDENTIAL_STATUSES.map((r) => (
                  <option key={r} value={r}>
                    {RESIDENTIAL_STATUS_LABELS[r]}
                  </option>
                ))}
              </NativeSelect>
            </FormField>
          ) : (
            <input type="hidden" name="residentialStatus" value="" />
          )}
          <FormField id={fid("isPrepaid")} label="Prepaid meter" error={error("isPrepaid")}>
            <NativeSelect
              {...fieldA11y(fid("isPrepaid"), error("isPrepaid"))}
              name="isPrepaid"
              value={values.isPrepaid}
              onChange={(e) => set("isPrepaid", e.target.value === "yes" ? "yes" : "no")}
            >
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </NativeSelect>
          </FormField>
          <FormField id={fid("hasNetMetering")} label="Net metering (solar export)" error={error("hasNetMetering")}>
            <NativeSelect
              {...fieldA11y(fid("hasNetMetering"), error("hasNetMetering"))}
              name="hasNetMetering"
              value={values.hasNetMetering}
              onChange={(e) => set("hasNetMetering", e.target.value === "yes" ? "yes" : "no")}
            >
              <option value="no">No</option>
              <option value="yes">Yes</option>
            </NativeSelect>
          </FormField>
        </div>
      </fieldset>

      <div className="flex items-start justify-between gap-4 rounded-xl border bg-muted/40 p-4">
        <div className="space-y-0.5">
          <label htmlFor={fid("status")} className="text-sm font-medium">
            Active connection
          </label>
          <p id={`${fid("status")}-hint`} className="text-[0.8125rem] text-muted-foreground">
            Inactive connections are kept with their history but excluded from reminders and forecasts.
          </p>
        </div>
        <Switch
          id={fid("status")}
          aria-describedby={`${fid("status")}-hint`}
          checked={values.status === "active"}
          onCheckedChange={(checked) => set("status", checked ? "active" : "inactive")}
        />
      </div>

      <div className="flex flex-col-reverse gap-2 border-t pt-6 sm:flex-row sm:justify-end">
        <Button asChild variant="outline">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
        <Button type="submit" disabled={pending || state.status === "success"}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          {pending ? "Saving…" : mode === "create" ? "Add connection" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
