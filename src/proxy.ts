import { NextResponse, type NextRequest } from "next/server";

import { isProtectedPath, LOGIN_PATH, SESSION_COOKIE_NAME } from "@/config/routes";

/**
 * Optimistic route protection: requests to app pages without a session
 * cookie are redirected to the login page before rendering. This is a UX
 * shortcut, NOT the security boundary — every page and server action
 * re-verifies the session on the server (modules/auth/server.ts).
 *
 * Phase 5 will also refresh Supabase sessions here.
 */

export function proxy(request: NextRequest) {
  if (isProtectedPath(request.nextUrl.pathname) && !request.cookies.has(SESSION_COOKIE_NAME)) {
    return NextResponse.redirect(new URL(LOGIN_PATH, request.url));
  }
  return NextResponse.next();
}

export const config = {
  // /api is excluded: route handlers check the session themselves, and the
  // proxy would buffer (and above 10 MB silently truncate) upload bodies.
  // /vendor holds the self-hosted OCR and PDF assets.
  matcher: ["/((?!api/|_next/static|_next/image|vendor/|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|webp|ico)$).*)"],
};
