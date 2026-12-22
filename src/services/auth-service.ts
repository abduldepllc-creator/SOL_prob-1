import type { Repositories } from "@/data/repositories";
import type { AuthUser } from "@/domain/auth/types";
import { signInSchema } from "@/lib/validation/auth-schemas";
import { validate } from "@/lib/validation";
import type { Result } from "@/types/result";

export interface DemoAccountHint {
  email: string;
  password: string;
}

export interface AuthServiceDependencies {
  repos: Pick<Repositories, "auth">;
  /** Present only when the mock adapter is active. */
  demoAccount: DemoAccountHint | null;
}

export function createAuthService({ repos, demoAccount }: AuthServiceDependencies) {
  return {
    async signIn(input: unknown): Promise<Result<AuthUser>> {
      const parsed = validate(signInSchema, input);
      if (!parsed.ok) return parsed;
      return repos.auth.signInWithPassword(parsed.value);
    },

    /** Signs in with the predictable development account (mock adapter only). */
    async signInAsDemo(): Promise<Result<AuthUser>> {
      if (!demoAccount) {
        return { ok: false, error: { code: "UNAVAILABLE", message: "Demo login is only available in mock mode." } };
      }
      return repos.auth.signInWithPassword(demoAccount);
    },

    signOut(): Promise<void> {
      return repos.auth.signOut();
    },

    getSessionUser(): Promise<AuthUser | null> {
      return repos.auth.getSessionUser();
    },

    getDemoAccountHint(): DemoAccountHint | null {
      return demoAccount;
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
