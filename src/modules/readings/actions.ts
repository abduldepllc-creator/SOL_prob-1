"use server";

import { revalidatePath } from "next/cache";

import type { MeterRegisterKind } from "@/domain/connections/types";
import type { ReadingValue } from "@/domain/readings/types";
import { errorState, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

import { registerValuesFromForm, text } from "./form-data";

/**
 * Meter reading server actions. Each re-verifies the session; the services
 * validate everything and only act on the signed-in user's records.
 */

export type ReadingFormState =
  | FormState
  | {
      status: "needs_resolution";
      message: string;
      lowerThanPrevious: MeterRegisterKind[];
      previous: { readAt: string; values: ReadingValue[] };
      meterId: string;
    };

function revalidateReadings(connectionId: string) {
  revalidatePath("/dashboard");
  revalidatePath("/readings");
  revalidatePath(`/connections/${connectionId}`);
  revalidatePath(`/connections/${connectionId}/timeline`);
}

function readingInput(formData: FormData) {
  return {
    connectionId: text(formData, "connectionId"),
    meterId: text(formData, "meterId"),
    readAt: text(formData, "readAt"),
    values: registerValuesFromForm(formData),
    notes: text(formData, "notes"),
    photoDocumentId: text(formData, "photoDocumentId"),
    saveAsUnconfirmed: text(formData, "saveAsUnconfirmed") === "true",
  };
}

export async function submitReadingAction(_prev: ReadingFormState, formData: FormData): Promise<ReadingFormState> {
  const user = await requireUser();
  const supersedesId = text(formData, "supersedesId");
  const input = readingInput(formData);
  const services = getServices();
  const result = supersedesId
    ? await services.readings.correct(user.id, { ...input, supersedesId, correctionReason: text(formData, "correctionReason") })
    : await services.readings.submit(user.id, input);
  if (!result.ok) return errorState(result.error);
  const outcome = result.value;
  if (outcome.status === "needs_resolution") {
    return {
      status: "needs_resolution",
      message: "This reading is lower than the previous one. What happened?",
      lowerThanPrevious: outcome.lowerThanPrevious,
      previous: outcome.previous,
      meterId: outcome.meterId,
    };
  }
  revalidateReadings(input.connectionId ?? "");
  const parts = [
    supersedesId ? "Correction saved. The original reading stays in the history." : "Reading saved.",
    outcome.confirmed ? null : "It is marked as unconfirmed and is not used in calculations until you confirm it.",
    outcome.unitsSincePrevious ? `≈ ${Number(outcome.unitsSincePrevious).toLocaleString("en-PK", { maximumFractionDigits: 1 })} kWh since the previous reading.` : null,
    outcome.unusual ? "This is much higher than your recent usage — please double-check it." : null,
  ];
  return { status: "success", message: parts.filter(Boolean).join(" ") };
}

export async function replaceMeterAction(connectionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().readings.replaceMeter(user.id, {
    connectionId,
    oldMeterId: text(formData, "oldMeterId"),
    replacedOn: text(formData, "replacedOn"),
    closingReadAt: text(formData, "closingReadAt"),
    closingValues: registerValuesFromForm(formData, "closing"),
    serialNumber: text(formData, "serialNumber"),
    meteringMode: text(formData, "meteringMode"),
    multiplier: text(formData, "multiplier"),
    openingReadAt: text(formData, "openingReadAt"),
    openingValues: registerValuesFromForm(formData, "opening"),
    notes: text(formData, "notes"),
  });
  if (!result.ok) return errorState(result.error);
  revalidateReadings(connectionId);
  return { status: "success", message: "Meter replaced. The old meter's final reading and the new meter's first reading were saved.", redirectTo: `/connections/${connectionId}/timeline` };
}

export async function correctMeterSettingAction(connectionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().readings.correctMeterSetting(user.id, {
    setting: text(formData, "setting"),
    connectionId,
    meterId: text(formData, "meterId"),
    newValue: text(formData, "newValue"),
    reason: text(formData, "reason"),
    confirmed: text(formData, "confirmed") === "on" ? true : undefined,
  });
  if (!result.ok) return errorState(result.error);
  revalidateReadings(connectionId);
  revalidatePath(`/connections/${connectionId}/edit`);
  return { status: "success", message: "Correction recorded. Usage has been recalculated.", redirectTo: `/connections/${connectionId}/timeline` };
}
