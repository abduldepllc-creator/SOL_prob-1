"use client";

import { FormField, fieldA11y } from "@/components/forms/form-field";
import { Input } from "@/components/ui/input";
import type { MeterRegisterKind } from "@/domain/connections/types";
import { DIAL_DIGITS_MAX, DIAL_DIGITS_MIN } from "@/domain/readings/types";
import type { FieldErrors } from "@/types/result";

const LABELS: Record<MeterRegisterKind, string> = {
  total: "Total",
  peak: "Peak",
  off_peak: "Off-peak",
  import: "Import",
  export: "Export",
};

/**
 * One value input per register of the meter. Field names follow
 * form-data.ts: [prefix_]value_<register>, rolledOver_<register>, dialDigits_<register>.
 * Errors come back keyed by "values.<register>.value" (or "<prefix>Values.…").
 */
export function RegisterInputs({
  fid,
  registers,
  prefix = "",
  errorPrefix = "values",
  errors,
  rolloverFor = [],
  defaults,
  legend,
}: {
  fid: (name: string) => string;
  registers: readonly MeterRegisterKind[];
  prefix?: string;
  errorPrefix?: string;
  errors: FieldErrors;
  /** Registers for which the user said the dial rolled over: shows the digits field. */
  rolloverFor?: readonly MeterRegisterKind[];
  defaults?: Partial<Record<MeterRegisterKind, string>>;
  legend?: string;
}) {
  const p = prefix ? `${prefix}_` : "";
  const multi = registers.length > 1;
  return (
    <div className={multi ? "grid gap-5 sm:grid-cols-2" : "space-y-5"}>
      {registers.map((register) => {
        const valueId = fid(`${p}value_${register}`);
        const valueError = errors[`${errorPrefix}.${register}.value`]?.[0] ?? errors[`${errorPrefix}.${register}`]?.[0];
        const digitsId = fid(`${p}dialDigits_${register}`);
        const digitsError = errors[`${errorPrefix}.${register}.dialDigits`]?.[0];
        const rolled = rolloverFor.includes(register);
        return (
          <div key={register} className="space-y-3">
            <FormField
              id={valueId}
              label={multi ? `${LABELS[register]} reading (kWh)` : (legend ?? "Meter reading (kWh)")}
              hint="The number on the meter display. Commas are fine."
              error={valueError}
            >
              <Input
                {...fieldA11y(valueId, valueError, true)}
                name={`${p}value_${register}`}
                inputMode="decimal"
                autoComplete="off"
                defaultValue={defaults?.[register] ?? ""}
                className="numeric"
                required
              />
            </FormField>
            {rolled ? (
              <div className="space-y-3 rounded-lg border border-dashed p-3">
                <input type="hidden" name={`${p}rolledOver_${register}`} value="on" />
                <p className="text-sm text-muted-foreground">
                  The {LABELS[register].toLowerCase()} dial passed its maximum and restarted from zero. Units are
                  counted up to the maximum and then from zero.
                </p>
                <FormField
                  id={digitsId}
                  label="Digits on the dial (before the decimal point)"
                  hint={`For example 5 for a dial that goes up to 99999 (${DIAL_DIGITS_MIN}–${DIAL_DIGITS_MAX}).`}
                  error={digitsError}
                >
                  <Input
                    {...fieldA11y(digitsId, digitsError, true)}
                    name={`${p}dialDigits_${register}`}
                    inputMode="numeric"
                    className="numeric w-28"
                    required
                  />
                </FormField>
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
