import "server-only";

import { cookies } from "next/headers";

import type { SessionStore } from "./mock-repositories";

import { SESSION_COOKIE_NAME } from "@/config/routes";

/**
 * Stores the mock session token in an HttpOnly cookie. `set`/`clear` may only
 * run inside Server Actions or Route Handlers (a Next.js rule for cookies).
 */
export function createCookieSessionStore(secure: boolean): SessionStore {
  return {
    async get() {
      return (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    },
    async set(token, maxAgeSeconds) {
      (await cookies()).set(SESSION_COOKIE_NAME, token, {
        httpOnly: true,
        sameSite: "lax",
        secure,
        path: "/",
        maxAge: maxAgeSeconds,
      });
    },
    async clear() {
      (await cookies()).delete(SESSION_COOKIE_NAME);
    },
  };
}
