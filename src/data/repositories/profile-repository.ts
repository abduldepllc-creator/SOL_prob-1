import type { Profile, ProfileUpdate } from "@/domain/profiles/types";
import type { Result } from "@/types/result";

/**
 * Profiles are owned by exactly one user (profile.id === user id).
 * Every method is scoped by the acting user's id; a user can never read or
 * change another user's profile (mirrors the RLS policy in the database).
 */
export interface ProfileRepository {
  getByUserId(userId: string): Promise<Result<Profile>>;
  update(userId: string, update: ProfileUpdate): Promise<Result<Profile>>;
}
