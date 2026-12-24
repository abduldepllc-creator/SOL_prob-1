import "server-only";

import { cache } from "react";

import { getCurrentUser } from "@/modules/auth/server";
import { getServices } from "@/services";

/**
 * The signed-in user's alerts, worked out once per request (the menu count and the alerts page share it). In-app
 * only: nothing is sent and no background job runs.
 */
export const getAlerts = cache(async () => {
  const user = await getCurrentUser();
  if (!user) return null;
  const result = await getServices().alerts.list(user.id);
  return result.ok ? result.value : null;
});

/** The number of alerts showing now, for the menu; 0 when signed out or when they cannot be worked out. */
export async function getAlertCount(): Promise<number> {
  return (await getAlerts())?.count ?? 0;
}
