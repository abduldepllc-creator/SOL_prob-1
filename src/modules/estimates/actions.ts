"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireUser } from "@/modules/auth/server";
import { getServices } from "@/services";
import type { CycleRequest } from "@/services/estimate-service";

/**
 * Saving the confirmed next reading date (P3-10). Each action re-verifies the
 * session; the estimate service checks the date exactly as the estimate screen
 * does and acts only on the signed-in user's connection.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const START_FIELDS = ["startDate", "startTotal", "startPeak", "startOffPeak"] as const;

const text = (formData: FormData, name: string) => {
  const v = formData.get(name);
  return typeof v === "string" ? v : undefined;
};

/** Only the three cycle pages, never a path taken from the form. */
function pagePath(page: string | undefined, connectionId: string, params: URLSearchParams): string {
  const query = new URLSearchParams(params);
  let path: string;
  if (page === "forecast" || page === "budget") {
    path = `/${page}`;
    query.set("connection", connectionId);
  } else {
    path = `/connections/${connectionId}/estimate`;
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

function revalidateCycle(connectionId: string) {
  revalidatePath("/dashboard");
  revalidatePath("/forecast");
  revalidatePath("/budget");
  revalidatePath(`/connections/${connectionId}/estimate`);
}

export async function saveNextReadingDateAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const connectionId = text(formData, "connectionId") ?? "";
  if (!UUID.test(connectionId)) redirect("/dashboard");
  const page = text(formData, "page");
  const request: CycleRequest = { nextReadingDate: text(formData, "nextReadingDate") ?? "" };
  const keep = new URLSearchParams();
  for (const name of START_FIELDS) {
    const value = text(formData, name);
    if (value !== undefined) {
      request[name] = value;
      keep.set(name, value);
    }
  }
  const result = await getServices().estimates.saveNextReadingDate(user.id, connectionId, request);
  if (result.ok && result.value.saved) {
    revalidateCycle(connectionId);
    redirect(pagePath(page, connectionId, keep));
  }
  // Not saved: show the page with the date in its address, which displays the reason.
  keep.set("nextReadingDate", request.nextReadingDate ?? "");
  redirect(pagePath(page, connectionId, keep));
}

export async function clearNextReadingDateAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const connectionId = text(formData, "connectionId") ?? "";
  if (!UUID.test(connectionId)) redirect("/dashboard");
  await getServices().estimates.clearNextReadingDate(user.id, connectionId);
  revalidateCycle(connectionId);
  redirect(pagePath(text(formData, "page"), connectionId, new URLSearchParams()));
}
