import "server-only";

import { connection } from "next/server";
import { redirect } from "next/navigation";
import { cache } from "react";

import { LOGIN_PATH } from "@/config/routes";
import type { AuthUser } from "@/domain/auth/types";
import { getServices } from "@/services";

/**
 * Data-access-layer helpers for the current session. Every protected page
 * and every server action re-verifies the session here, close to the data —
 * proxy.ts only performs an optimistic early redirect.
 */
export const getCurrentUser = cache(async (): Promise<AuthUser | null> => {
  // Mark the render as request-time before touching the data layer, so
  // nothing session-related is ever prerendered at build time.
  await connection();
  return getServices().auth.getSessionUser();
});

export async function requireUser(): Promise<AuthUser> {
  const user = await getCurrentUser();
  if (!user) redirect(LOGIN_PATH);
  return user;
}
