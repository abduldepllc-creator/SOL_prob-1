"use client";

import { FlaskConical, Loader2, LogIn } from "lucide-react";
import { useActionState, useState } from "react";

import { FormAlert, FormField, fieldA11y } from "@/components/forms/form-field";
import { useFieldIds } from "@/components/forms/use-field-ids";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { idleFormState } from "@/lib/forms";
import { validate } from "@/lib/validation";
import { signInSchema } from "@/lib/validation/auth-schemas";
import type { FieldErrors } from "@/types/result";

import { signInAction, signInAsDemoAction } from "../actions";

export interface DemoAccountHint {
  email: string;
  password: string;
}

export function LoginForm({ demoAccount }: { demoAccount: DemoAccountHint | null }) {
  const fid = useFieldIds();
  const [state, formAction, pending] = useActionState(signInAction, idleFormState);
  const [demoState, demoAction, demoPending] = useActionState(signInAsDemoAction, idleFormState);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [clientErrors, setClientErrors] = useState<FieldErrors | null>(null);

  const serverErrors = state.status === "error" ? state.fieldErrors : undefined;
  const errors = clientErrors ?? serverErrors ?? {};
  const formMessage =
    state.status === "error" && !serverErrors ? state.message : demoState.status === "error" ? demoState.message : null;

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    const result = validate(signInSchema, { email, password });
    if (!result.ok) {
      event.preventDefault();
      setClientErrors(result.error.fieldErrors ?? {});
      return;
    }
    setClientErrors(null);
  }

  return (
    <div className="space-y-6">
      <form action={formAction} onSubmit={handleSubmit} noValidate className="space-y-4">
        {formMessage ? <FormAlert message={formMessage} /> : null}

        <FormField id={fid("email")} label="Email" error={errors.email?.[0]}>
          <Input
            {...fieldA11y(fid("email"), errors.email?.[0])}
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="h-10"
          />
        </FormField>

        <FormField id={fid("password")} label="Password" error={errors.password?.[0]}>
          <Input
            {...fieldA11y(fid("password"), errors.password?.[0])}
            name="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="h-10"
          />
        </FormField>

        <Button type="submit" size="lg" className="w-full" disabled={pending || demoPending}>
          {pending ? <Loader2 className="animate-spin" /> : <LogIn />}
          {pending ? "Signing in…" : "Sign in"}
        </Button>
      </form>

      {demoAccount ? (
        <div className="space-y-3 rounded-xl border border-dashed border-demo/35 bg-demo-soft p-4">
          <div className="flex items-start gap-2.5">
            <FlaskConical className="mt-0.5 size-4 shrink-0 text-demo" aria-hidden="true" />
            <div className="space-y-1 text-sm">
              <p className="font-semibold text-demo">Development demo account</p>
              <p className="text-foreground/75">
                Mock authentication is active. Sign in with{" "}
                <code className="rounded bg-card px-1 py-0.5 font-mono text-xs">{demoAccount.email}</code> /{" "}
                <code className="rounded bg-card px-1 py-0.5 font-mono text-xs">{demoAccount.password}</code>, or use
                one click:
              </p>
            </div>
          </div>
          <form action={demoAction}>
            <Button
              type="submit"
              variant="outline"
              className="w-full border-demo/30 bg-card text-demo hover:bg-card hover:text-demo"
              disabled={pending || demoPending}
            >
              {demoPending ? <Loader2 className="animate-spin" /> : <FlaskConical />}
              {demoPending ? "Opening demo…" : "Continue with demo account"}
            </Button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
