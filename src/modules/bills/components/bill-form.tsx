"use client";

import { AlertTriangle, CircleHelp, Loader2, Plus, Save, ScanText, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { NativeSelect } from "@/components/forms/native-select";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BillWarning } from "@/domain/bills/reconcile";
import { BILL_LINE_ITEM_TYPES, type BillTrackedField } from "@/domain/bills/types";
import type { MeterRegisterKind } from "@/domain/connections/types";
import { formatPaisa, parseRupeesToPaisa, toPaisa } from "@/domain/shared/money";
import { cn } from "@/lib/utils";
import type { FieldErrors } from "@/types/result";

import { createBillAction, previewBillAction, updateBillAction, type BillSaveState } from "../actions";
import {
  billRegistersFor,
  newLineItemKey,
  readValuesPayload,
  toBillPayload,
  type BillFormValues,
  type BillRegister,
  type ReviewState,
} from "../form-model";
import { LINE_ITEM_TYPE_LABELS, REGISTER_LABELS } from "../labels";

export interface BillFormConnection {
  id: string;
  nickname: string;
  meterRegisters: readonly MeterRegisterKind[];
  tariffCategoryId: string | null;
}

export interface BillFormTariff {
  id: string;
  name: string;
}

function ReviewHint({ status, confidence }: { status?: ReviewState["status"][BillTrackedField]; confidence?: number }) {
  if (!status) return null;
  if (status === "found")
    return (
      <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
        <ScanText className="size-3.5" aria-hidden="true" /> Read from the bill — please check
      </span>
    );
  if (status === "uncertain")
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-warning">
        <CircleHelp className="size-3.5" aria-hidden="true" /> Not sure{confidence !== undefined ? ` (${Math.round(confidence * 100)}% confidence)` : ""} — check carefully
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground">
      <AlertTriangle className="size-3.5" aria-hidden="true" /> Not found — enter it if it is on the bill
    </span>
  );
}

const reviewRing = (status?: string) =>
  status === "uncertain" ? "rounded-xl bg-warning-soft/60 p-2 -m-2 ring-1 ring-warning/50" : status === "missing" ? "rounded-xl p-2 -m-2 ring-1 ring-dashed ring-border" : undefined;

/**
 * Manual entry, document review and editing all use this form. With
 * `review`, each field shows whether it was read from the document, is
 * uncertain, or was not found. Nothing is saved until the user presses Save.
 */
export function BillForm({
  mode,
  billId,
  connections,
  tariffs,
  initialValues,
  review,
  documentId,
  extractionMeta,
  detectedReference,
  connectionFixed,
  cancelHref,
}: {
  mode: "create" | "edit";
  billId?: string;
  connections: BillFormConnection[];
  tariffs: BillFormTariff[];
  initialValues: BillFormValues;
  review?: ReviewState;
  documentId?: string | null;
  /** Reading metadata only (no text): engine, parser id, page count, duration, confidences. */
  extractionMeta?: unknown;
  detectedReference?: string | null;
  connectionFixed?: boolean;
  cancelHref: string;
}) {
  const router = useRouter();
  const fid = useFieldIds();
  const [values, setValues] = useState<BillFormValues>(initialValues);
  const [state, setState] = useState<BillSaveState>({ status: "idle" });
  const [warnings, setWarnings] = useState<BillWarning[] | null>(null);
  const [pending, startTransition] = useTransition();

  const connection = connections.find((c) => c.id === values.connectionId);
  // The meter's registers, plus any the bill already has values for (e.g. a bill from before a meter change).
  const registers: BillRegister[] = (["total", "peak", "off_peak"] as const).filter(
    (r) =>
      billRegistersFor(connection?.meterRegisters).includes(r) ||
      initialValues.registers[r].previous !== "" ||
      initialValues.registers[r].current !== "",
  );
  const errors: FieldErrors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  const error = (key: string) => errors[key]?.[0];
  const formMessage = state.status === "error" && !state.fieldErrors ? state.message : state.status === "error" ? "Please correct the highlighted fields." : null;
  const status = (field: BillTrackedField) => review?.status[field];

  function update(patch: Partial<BillFormValues>) {
    setValues((v) => ({ ...v, ...patch }));
    setWarnings(null); // re-check before saving
  }
  function setRegister(r: BillRegister, part: "previous" | "current", value: string) {
    update({ registers: { ...values.registers, [r]: { ...values.registers[r], [part]: value } } });
  }
  function setLineItem(key: string, patch: Partial<BillFormValues["lineItems"][number]>) {
    update({ lineItems: values.lineItems.map((li) => (li.key === key ? { ...li, ...patch } : li)) });
  }

  const payload = () =>
    toBillPayload(values, registers, {
      documentId: mode === "create" ? (documentId ?? null) : null,
    });

  function focusFirstError(fieldErrors?: FieldErrors) {
    const first = Object.keys(fieldErrors ?? {})[0];
    if (!first) return;
    const id = first.startsWith("lineItems.")
      ? fid(`li-${first.split(".")[1]}-${first.split(".")[2] === "type" ? "type" : first.split(".")[2] === "label" ? "label" : "amount"}`)
      : first.startsWith("registers.")
        ? fid(`reg-${first.split(".")[1]}-${first.split(".")[2] === "previousReading" ? "previous" : "current"}`)
        : fid(first);
    setTimeout(() => document.getElementById(id)?.focus(), 0);
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    startTransition(async () => {
      // First press: check consistency. If anything looks off, show it and let the user save anyway.
      if (warnings === null) {
        const preview = await previewBillAction(payload());
        if (!preview.ok) {
          setState({ status: "error", message: preview.message, fieldErrors: preview.fieldErrors });
          focusFirstError(preview.fieldErrors);
          return;
        }
        setState({ status: "idle" });
        if (preview.warnings.length > 0) {
          setWarnings(preview.warnings);
          return;
        }
      }
      const result =
        mode === "create"
          ? await createBillAction({
              bill: payload(),
              extraction: extractionMeta,
              detectedReference,
              readValues: documentId && review ? readValuesPayload(review, registers) : undefined,
            })
          : await updateBillAction(billId ?? "", { bill: payload() });
      setState(result);
      if (result.status === "success") {
        toast.success(result.message);
        router.push(result.redirectTo);
      } else if (result.status === "error") {
        setWarnings(null);
        focusFirstError(result.fieldErrors);
      }
    });
  }

  const lineTotal = values.lineItems.reduce<number | null>((sum, li) => {
    const p = parseRupeesToPaisa(li.amount);
    return sum === null || p === null ? null : sum + p;
  }, 0);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8" aria-label={mode === "create" ? "Bill details" : "Edit bill"}>
      {formMessage ? <FormAlert message={formMessage} /> : null}

      <fieldset className="space-y-5">
        <legend className="mb-4 text-sm font-semibold">Bill</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField id={fid("connectionId")} label="Connection" error={error("connectionId")}>
            <NativeSelect
              {...fieldA11y(fid("connectionId"), error("connectionId"))}
              value={values.connectionId}
              disabled={connectionFixed || mode === "edit"}
              onChange={(e) => {
                const next = connections.find((c) => c.id === e.target.value);
                update({ connectionId: e.target.value, tariffCategoryId: values.tariffCategoryId || next?.tariffCategoryId || "" });
              }}
            >
              <option value="" disabled>
                Select…
              </option>
              {connections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nickname}
                </option>
              ))}
            </NativeSelect>
          </FormField>
          <div className={reviewRing(status("billingMonth"))}>
            <FormField id={fid("billingMonth")} label="Billing month" error={error("billingMonth")} hint={<ReviewHint status={status("billingMonth")} confidence={review?.confidence.billingMonth} />}>
              <Input
                {...fieldA11y(fid("billingMonth"), error("billingMonth"), Boolean(review))}
                type="month"
                value={values.billingMonth}
                onChange={(e) => update({ billingMonth: e.target.value })}
                required
              />
            </FormField>
          </div>
          {(["issueDate", "readingDate", "dueDate"] as const).map((field) => (
            <div key={field} className={reviewRing(status(field))}>
              <FormField
                id={fid(field)}
                label={field === "issueDate" ? "Issue date" : field === "readingDate" ? "Reading date" : "Due date"}
                optional
                error={error(field)}
                hint={<ReviewHint status={status(field)} confidence={review?.confidence[field]} />}
              >
                <Input {...fieldA11y(fid(field), error(field), Boolean(review))} type="date" value={values[field]} onChange={(e) => update({ [field]: e.target.value })} />
              </FormField>
            </div>
          ))}
          <FormField id={fid("tariffCategoryId")} label="Tariff category" optional hint="As printed on the bill." error={error("tariffCategoryId")}>
            <NativeSelect
              {...fieldA11y(fid("tariffCategoryId"), error("tariffCategoryId"), true)}
              value={values.tariffCategoryId}
              onChange={(e) => update({ tariffCategoryId: e.target.value })}
            >
              <option value="">Not specified</option>
              {tariffs.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </NativeSelect>
          </FormField>
        </div>
      </fieldset>

      <fieldset className="space-y-5">
        <legend className="mb-4 text-sm font-semibold">Amounts</legend>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className={reviewRing(status("amountPayable"))}>
            <FormField
              id={fid("amountPayablePaisa")}
              label="Amount payable within due date (Rs)"
              error={error("amountPayablePaisa")}
              hint={review ? <ReviewHint status={status("amountPayable")} confidence={review.confidence.amountPayable} /> : "e.g. 16,421.50"}
            >
              <Input
                {...fieldA11y(fid("amountPayablePaisa"), error("amountPayablePaisa"), true)}
                inputMode="decimal"
                className="numeric"
                value={values.amountPayable}
                onChange={(e) => update({ amountPayable: e.target.value })}
                required
              />
            </FormField>
          </div>
          <div className={reviewRing(status("amountAfterDueDate"))}>
            <FormField
              id={fid("amountAfterDueDatePaisa")}
              label="Amount after due date (Rs)"
              optional
              error={error("amountAfterDueDatePaisa")}
              hint={<ReviewHint status={status("amountAfterDueDate")} confidence={review?.confidence.amountAfterDueDate} />}
            >
              <Input
                {...fieldA11y(fid("amountAfterDueDatePaisa"), error("amountAfterDueDatePaisa"), Boolean(review))}
                inputMode="decimal"
                className="numeric"
                value={values.amountAfterDueDate}
                onChange={(e) => update({ amountAfterDueDate: e.target.value })}
              />
            </FormField>
          </div>
        </div>
      </fieldset>

      <fieldset className={cn("space-y-5", reviewRing(status("registers")))}>
        <legend className="mb-1 text-sm font-semibold">Meter readings printed on the bill</legend>
        <p className="text-sm text-muted-foreground">
          Kept with the bill, separate from your own readings. <ReviewHint status={status("registers")} confidence={review?.confidence.registers} />
        </p>
        <div className="space-y-4">
          {registers.map((r) => (
            <div key={r} className="grid gap-4 sm:grid-cols-2">
              {(["previous", "current"] as const).map((part) => {
                const key = `registers.${r}.${part === "previous" ? "previousReading" : "currentReading"}`;
                const id = fid(`reg-${r}-${part}`);
                return (
                  <FormField
                    key={part}
                    id={id}
                    label={`${registers.length > 1 ? `${REGISTER_LABELS[r]} — ` : ""}${part === "previous" ? "Previous reading" : "Present reading"}`}
                    optional
                    error={error(key)}
                  >
                    <Input
                      {...fieldA11y(id, error(key))}
                      inputMode="decimal"
                      className="numeric"
                      value={values.registers[r][part]}
                      onChange={(e) => setRegister(r, part, e.target.value)}
                    />
                  </FormField>
                );
              })}
            </div>
          ))}
          <div className={reviewRing(status("unitsBilled"))}>
            <FormField
              id={fid("unitsBilled")}
              label="Units billed (kWh)"
              optional
              error={error("unitsBilled")}
              hint={<ReviewHint status={status("unitsBilled")} confidence={review?.confidence.unitsBilled} />}
              className="sm:w-1/2 sm:pr-2"
            >
              <Input
                {...fieldA11y(fid("unitsBilled"), error("unitsBilled"), Boolean(review))}
                inputMode="decimal"
                className="numeric"
                value={values.unitsBilled}
                onChange={(e) => update({ unitsBilled: e.target.value })}
              />
            </FormField>
          </div>
          <FormField
            id={fid("readingEstimated")}
            label="Does the bill say the reading was estimated?"
            optional
            error={error("readingEstimated")}
            hint="Only if the bill says so. The bill investigator marks an estimated reading as worth checking."
            className="sm:w-1/2 sm:pr-2"
          >
            <NativeSelect
              {...fieldA11y(fid("readingEstimated"), error("readingEstimated"))}
              value={values.readingEstimated}
              onChange={(e) => update({ readingEstimated: e.target.value as typeof values.readingEstimated })}
            >
              <option value="">Not sure</option>
              <option value="no">No, read from the meter</option>
              <option value="yes">Yes, estimated</option>
            </NativeSelect>
          </FormField>
          {registers.includes("peak") ? (
            <FormField
              id={fid("mdiKw")}
              label="Maximum demand, MDI (kW)"
              optional
              error={error("mdiKw")}
              hint="Printed on time-of-use bills. Without it, a fixed-charge estimate can only show a minimum."
              className="sm:w-1/2 sm:pr-2"
            >
              <Input
                {...fieldA11y(fid("mdiKw"), error("mdiKw"))}
                inputMode="decimal"
                className="numeric"
                value={values.mdiKw}
                onChange={(e) => update({ mdiKw: e.target.value })}
              />
            </FormField>
          ) : null}
        </div>
      </fieldset>

      <fieldset className={cn("space-y-4", reviewRing(status("lineItems")))}>
        <legend className="mb-1 text-sm font-semibold">Charges</legend>
        <p className="text-sm text-muted-foreground">
          Optional. Use a minus sign for credits, e.g. -300. <ReviewHint status={status("lineItems")} confidence={review?.confidence.lineItems} />
        </p>
        {error("lineItems") ? <p className="text-[0.8125rem] font-medium text-destructive" role="alert">{error("lineItems")}</p> : null}
        <ul className="space-y-3">
          {values.lineItems.map((li, i) => (
            <li key={li.key} className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_8rem_auto] sm:items-end">
              <FormField id={fid(`li-${i}-type`)} label="Type" error={error(`lineItems.${i}.type`)}>
                <NativeSelect {...fieldA11y(fid(`li-${i}-type`), error(`lineItems.${i}.type`))} value={li.type} onChange={(e) => setLineItem(li.key, { type: e.target.value as typeof li.type })}>
                  <option value="" disabled>
                    Select…
                  </option>
                  {BILL_LINE_ITEM_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {LINE_ITEM_TYPE_LABELS[t]}
                    </option>
                  ))}
                </NativeSelect>
              </FormField>
              <FormField id={fid(`li-${i}-label`)} label="Description" error={error(`lineItems.${i}.label`)}>
                <Input {...fieldA11y(fid(`li-${i}-label`), error(`lineItems.${i}.label`))} value={li.label} maxLength={80} onChange={(e) => setLineItem(li.key, { label: e.target.value })} />
              </FormField>
              <FormField id={fid(`li-${i}-amount`)} label="Amount (Rs)" error={error(`lineItems.${i}.amountPaisa`)}>
                <Input
                  {...fieldA11y(fid(`li-${i}-amount`), error(`lineItems.${i}.amountPaisa`))}
                  inputMode="decimal"
                  className="numeric"
                  value={li.amount}
                  onChange={(e) => setLineItem(li.key, { amount: e.target.value })}
                />
              </FormField>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => update({ lineItems: values.lineItems.filter((x) => x.key !== li.key) })}
                aria-label={`Remove charge ${i + 1}`}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={values.lineItems.length >= 40}
            onClick={() => update({ lineItems: [...values.lineItems, { key: newLineItemKey(), type: "", label: "", amount: "" }] })}
          >
            <Plus data-icon="inline-start" /> Add charge
          </Button>
          {values.lineItems.length > 0 ? (
            <p className="numeric text-sm text-muted-foreground" aria-live="polite">
              Charges total: {lineTotal === null ? "—" : formatPaisa(toPaisa(lineTotal), { showPaisa: true })}
            </p>
          ) : null}
        </div>
      </fieldset>

      {warnings && warnings.length > 0 ? (
        <div role="alert" className="space-y-2 rounded-xl border border-warning/40 bg-warning-soft p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="size-4" aria-hidden="true" /> Some values don&apos;t add up
          </p>
          <ul className="list-disc space-y-1 pl-5">
            {warnings.map((w) => (
              <li key={w.code}>{w.message}</li>
            ))}
          </ul>
          <p className="text-muted-foreground">Check them against the bill. You can still save, and fix them later.</p>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Save data-icon="inline-start" />}
          {warnings && warnings.length > 0 ? "Save anyway" : mode === "create" ? "Save bill" : "Save changes"}
        </Button>
        <Button asChild variant="ghost">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </div>
    </form>
  );
}
