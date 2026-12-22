"use client";

import { useCallback, useId } from "react";

/**
 * Unique, stable element ids for a form's fields.
 *
 * With Cache Components, recently visited routes stay mounted (hidden) inside
 * React <Activity>, so two copies of a form can be in the document at once
 * (for example "new connection" and "edit connection"). Fixed ids such as
 * id="nickname" would then be duplicated, and <label for> would point at two
 * controls ("Metering Metering"). Every form derives its ids from useId().
 */
export function useFieldIds(): (name: string) => string {
  const base = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  return useCallback((name: string) => `f${base}-${name}`, [base]);
}
