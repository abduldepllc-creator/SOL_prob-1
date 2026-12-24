"use server";

import { revalidatePath } from "next/cache";

import { errorState, type FormState } from "@/lib/forms";
import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

/**
 * Unit budget server actions. Each re-verifies the session; the budget service
 * validates the units and acts only on the signed-in user's connection.
 */

function revalidateBudget() {
  revalidatePath("/budget");
  revalidatePath("/dashboard");
}

export async function setBudgetAction(connectionId: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const units = formData.get("units");
  const result = await getServices().budgets.set(user.id, connectionId, typeof units === "string" ? units : "");
  if (!result.ok) return errorState(result.error);
  revalidateBudget();
  return { status: "success", message: `Budget saved: ${Number(result.value.units).toLocaleString("en-PK")} units per billing cycle.` };
}

export async function endBudgetAction(connectionId: string): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().budgets.end(user.id, connectionId);
  if (!result.ok) return errorState(result.error);
  revalidateBudget();
  return { status: "success", message: "Budget removed. It is kept in your history." };
}
