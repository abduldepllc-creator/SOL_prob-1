"use server";

import { revalidatePath } from "next/cache";

import type { BillWarning } from "@/domain/bills/reconcile";
import { errorState, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";
import type { ReferenceCheckView } from "@/services/bill-service";
import type { FieldErrors } from "@/types/result";

/**
 * Bill server actions. Each re-verifies the session; the bill service
 * validates every value (the payload is untrusted) and only touches the
 * signed-in user's records.
 *
 * The browser sends the reviewed field values plus reading metadata
 * (engine, parser id, page count, per-field confidence). It never sends the
 * OCR text. A detected reference number is used once for a fingerprint
 * comparison and is not stored.
 */

export type BillSaveState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: FieldErrors }
  | { status: "success"; message: string; redirectTo: string; warnings: BillWarning[] };

export interface BillPayload {
  bill: unknown;
  extraction?: unknown;
  detectedReference?: string | null;
  /** Values exactly as read from the document (payload form). Provenance is worked out by the server. */
  readValues?: unknown;
}

function revalidateBills(connectionId?: string) {
  revalidatePath("/bills");
  revalidatePath("/dashboard");
  if (connectionId) revalidatePath(`/connections/${connectionId}/timeline`);
}

function connectionIdOf(bill: unknown): string | undefined {
  const id = (bill as { connectionId?: unknown } | null)?.connectionId;
  return typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id) ? id : undefined;
}

export async function createBillAction(payload: BillPayload): Promise<BillSaveState> {
  const user = await requireUser();
  const result = await getServices().bills.create(user.id, payload.bill, {
    extraction: payload.extraction,
    detectedReference: typeof payload.detectedReference === "string" ? payload.detectedReference : null,
    readValues: payload.readValues,
  });
  if (!result.ok) return errorState(result.error) as BillSaveState;
  revalidateBills(connectionIdOf(payload.bill));
  return { status: "success", message: "Bill saved.", redirectTo: `/bills/${result.value.id}`, warnings: result.value.warnings };
}

export async function updateBillAction(billId: string, payload: BillPayload): Promise<BillSaveState> {
  const user = await requireUser();
  const result = await getServices().bills.update(user.id, billId, payload.bill);
  if (!result.ok) return errorState(result.error) as BillSaveState;
  revalidateBills(connectionIdOf(payload.bill));
  revalidatePath(`/bills/${billId}`);
  return { status: "success", message: "Bill updated.", redirectTo: `/bills/${billId}`, warnings: result.value.warnings };
}

/** Consistency warnings for the values being reviewed. Saves nothing. */
export async function previewBillAction(bill: unknown): Promise<{ ok: true; warnings: BillWarning[] } | { ok: false; message: string; fieldErrors?: FieldErrors }> {
  const user = await requireUser();
  const result = await getServices().bills.preview(user.id, bill);
  if (!result.ok) return { ok: false, message: result.error.message, fieldErrors: result.error.fieldErrors };
  return { ok: true, warnings: result.value };
}

/** Compares the reference number detected on a document with the connection's. Nothing is stored. */
export async function checkReferenceAction(connectionId: string, detected: string | null): Promise<ReferenceCheckView | null> {
  const user = await requireUser();
  const result = await getServices().bills.checkReference(user.id, connectionId, detected);
  return result.ok ? result.value : null;
}

export async function deleteBillAction(billId: string): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().bills.remove(user.id, billId);
  if (!result.ok) return errorState(result.error);
  revalidateBills();
  return { status: "success", message: "Bill and its attached file deleted.", redirectTo: "/bills" };
}
