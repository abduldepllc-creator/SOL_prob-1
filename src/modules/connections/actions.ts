"use server";

import { revalidatePath } from "next/cache";

import { errorState, formDataToObject, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

/**
 * Connection server actions. Each one re-verifies the session (never trusts
 * the client), validates input in the service layer and only ever acts on the
 * signed-in user's records.
 */

function revalidateConnections(id?: string) {
  revalidatePath("/dashboard");
  revalidatePath("/connections");
  if (id) revalidatePath(`/connections/${id}`);
}

export async function createConnectionAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().connections.create(user.id, formDataToObject(formData));
  if (!result.ok) return errorState(result.error);
  revalidateConnections(result.value.id);
  return {
    status: "success",
    message: `"${result.value.nickname}" was added.`,
    redirectTo: `/connections/${result.value.id}`,
  };
}

export async function updateConnectionAction(
  connectionId: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().connections.update(user.id, connectionId, formDataToObject(formData));
  if (!result.ok) return errorState(result.error);
  revalidateConnections(connectionId);
  return {
    status: "success",
    message: "Changes saved.",
    redirectTo: `/connections/${connectionId}`,
  };
}

export async function setConnectionStatusAction(connectionId: string, status: string): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().connections.setStatus(user.id, connectionId, status);
  if (!result.ok) return errorState(result.error);
  revalidateConnections(connectionId);
  return {
    status: "success",
    message: `"${result.value.nickname}" is now ${result.value.status}.`,
  };
}

export async function deleteConnectionAction(connectionId: string): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().connections.remove(user.id, connectionId);
  if (!result.ok) return errorState(result.error);
  revalidateConnections();
  return { status: "success", message: "Connection deleted.", redirectTo: "/connections" };
}
