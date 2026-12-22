import { METER_REGISTER_KINDS } from "@/domain/connections/types";

/**
 * Turns reading form fields into the nested object the services validate.
 *   value_<register>, rolledOver_<register> ("on"), dialDigits_<register>
 * With a prefix (e.g. "closing"), fields are closing_value_<register>, …
 */
export function registerValuesFromForm(formData: FormData, prefix = "") {
  const p = prefix ? `${prefix}_` : "";
  const values: Record<string, { value: string; rolledOver: boolean; dialDigits?: string }> = {};
  for (const register of METER_REGISTER_KINDS) {
    const value = formData.get(`${p}value_${register}`);
    if (typeof value !== "string") continue;
    values[register] = {
      value,
      rolledOver: formData.get(`${p}rolledOver_${register}`) === "on",
      dialDigits: (formData.get(`${p}dialDigits_${register}`) as string | null) ?? undefined,
    };
  }
  return values;
}

export function text(formData: FormData, key: string): string | undefined {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}
