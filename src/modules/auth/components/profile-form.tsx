"use client";

import { Loader2, Save } from "lucide-react";
import { useActionState, useEffect, useState } from "react";
import { toast } from "sonner";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { idleFormState, type FormState } from "@/lib/forms";

export function ProfileForm({
  action,
  email,
  initialValues,
}: {
  action: (prev: FormState, formData: FormData) => Promise<FormState>;
  email: string;
  initialValues: { fullName: string; phone: string };
}) {
  const fid = useFieldIds();
  const [state, formAction, pending] = useActionState(action, idleFormState);
  const [values, setValues] = useState(initialValues);

  useEffect(() => {
    if (state.status === "success") toast.success(state.message);
  }, [state]);

  const errors = state.status === "error" ? (state.fieldErrors ?? {}) : {};
  return (
    <form action={formAction} className="space-y-5">
      {state.status === "error" && !state.fieldErrors ? <FormAlert message={state.message} /> : null}
      <FormField id={fid("email")} label="Email" hint="Your sign-in email cannot be changed here.">
        <Input {...fieldA11y(fid("email"), undefined, true)} value={email} readOnly disabled />
      </FormField>
      <FormField id={fid("fullName")} label="Full name" error={errors.fullName?.[0]}>
        <Input
          {...fieldA11y(fid("fullName"), errors.fullName?.[0])}
          name="fullName"
          autoComplete="name"
          maxLength={80}
          value={values.fullName}
          onChange={(e) => setValues((v) => ({ ...v, fullName: e.target.value }))}
        />
      </FormField>
      <FormField id={fid("phone")} label="Phone" optional error={errors.phone?.[0]} hint="Used for future reminders only.">
        <Input
          {...fieldA11y(fid("phone"), errors.phone?.[0], true)}
          name="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          placeholder="0300 1234567"
          value={values.phone}
          onChange={(e) => setValues((v) => ({ ...v, phone: e.target.value }))}
        />
      </FormField>
      <div className="flex justify-end border-t pt-5">
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <Save />}
          {pending ? "Saving…" : "Save profile"}
        </Button>
      </div>
    </form>
  );
}
