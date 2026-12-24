/**
 * Route prefixes that require a signed-in user. Kept free of UI imports so
 * proxy.ts stays lightweight. Must cover every page under app/(app).
 * A unit test checks this list against the navigation config.
 */
export const PROTECTED_PATH_PREFIXES = [
  "/dashboard",
  "/connections",
  "/readings",
  "/bills",
  "/forecast",
  "/budget",
  "/simulator",
  "/investigator",
  "/alerts",
  "/tariffs",
  "/settings",
] as const;

export function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

export const LOGIN_PATH = "/login";
export const HOME_AFTER_LOGIN = "/dashboard";

/** Name of the mock adapter's HttpOnly session cookie. */
export const SESSION_COOKIE_NAME = "bw_session";
