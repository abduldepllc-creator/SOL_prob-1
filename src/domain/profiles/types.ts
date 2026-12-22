export const SUPPORTED_LOCALES = ["en", "ur"] as const;
export type Locale = (typeof SUPPORTED_LOCALES)[number];

/** Mirrors public.profiles. One profile per auth user (same id). */
export interface Profile {
  id: string;
  fullName: string;
  phone: string | null;
  /** UI language preference. Only "en" is offered in Phase 1. */
  locale: Locale;
  /** IANA time zone used for billing-day boundaries. */
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileUpdate {
  fullName: string;
  phone: string | null;
}
