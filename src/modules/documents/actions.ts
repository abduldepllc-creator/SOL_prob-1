"use server";

import { errorState, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

/** Removes an upload the user decided not to keep (only while it is not saved with a record). */
export async function discardUploadAction(documentId: string): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().documents.discard(user.id, documentId);
  if (!result.ok) return errorState(result.error);
  return { status: "success", message: "File removed." };
}
