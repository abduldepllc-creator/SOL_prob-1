"use client";

import { Loader2, Save, X } from "lucide-react";
import { useActionState, useEffect } from "react";
import { toast } from "sonner";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { idleFormState, type FormState } from "@/lib/forms";

type Action = (prev: FormState, formData: FormData) => Promise<FormState>;

/** Set or change the unit budget of one connection; remove it. Units only. */
export function BudgetForm({ setAction, endAction, current }: { setAction: Action; endAction: Action | null; current: string | null }) {
  const fid = useFieldIds();
  const [state, formAction, pending] = useActionState(setAction, idleFormState);
  const [endState, endFormAction, ending] = useActionState(endAction ?? setAction, idleFormState);

  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
  }, [state]);
  useEffect(() => {
    if (endState.status === "success") toast.success(endState.message);
  }, [endState]);

  const error = state.status === "error" ? (state.fieldErrors?.units?.[0] ?? state.message) : undefined;
  return (
    <div className="space-y-3">
      <form action={formAction} className="flex flex-wrap items-end gap-3" aria-label="Unit budget">
        <FormField id={fid("units")} label="Units per billing cycle" error={error} className="min-w-52">
          <Input
            {...fieldA11y(fid("units"), error)}
            name="units"
            inputMode="decimal"
            defaultValue={current ? String(Number(current)) : ""}
            placeholder="e.g. 250"
            required
          />
        </FormField>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          {current ? "Change budget" : "Set budget"}
        </Button>
      </form>
      {endAction ? (
        <form action={endFormAction}>
          {endState.status === "error" ? <FormAlert message={endState.message} /> : null}
          <Button type="submit" variant="outline" disabled={ending}>
            {ending ? <Loader2 className="animate-spin" /> : <X />}
            Remove budget
          </Button>
        </form>
      ) : null}
    </div>
  );
}
