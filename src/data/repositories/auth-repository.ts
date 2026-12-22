import type { AuthUser, Credentials } from "@/domain/auth/types";
import type { Result } from "@/types/result";

/**
 * Authentication boundary. The mock adapter verifies demo credentials and
 * issues a signed cookie session; the Phase 5 Supabase adapter will delegate
 * to Supabase Auth (which manages its own cookies via @supabase/ssr).
 * Nothing outside src/data knows which implementation is active.
 */
export interface AuthRepository {
  /** Verifies credentials and establishes a session on success. */
  signInWithPassword(credentials: Credentials): Promise<Result<AuthUser>>;
  /** Ends the current session. Safe to call when signed out. */
  signOut(): Promise<void>;
  /** Returns the user of the current request's session, or null. */
  getSessionUser(): Promise<AuthUser | null>;
}
