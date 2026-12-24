"use server";

import { revalidatePath } from "next/cache";

import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";

/**
 * Dismisses one alert showing now. Re-verifies the session; the alert service acts only on the signed-in user's
 * connection and only on an alert that is showing now. The layout is revalidated so the menu count follows.
 */
export async function dismissAlertAction(connectionId: string, alertKey: string): Promise<void> {
  const user = await requireUser();
  await getServices().alerts.dismiss(user.id, connectionId, alertKey);
  revalidatePath("/", "layout");
}
