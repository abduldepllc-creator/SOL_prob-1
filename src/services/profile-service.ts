import type { Repositories } from "@/data/repositories";
import type { Profile } from "@/domain/profiles/types";
import { profileUpdateSchema } from "@/lib/validation/auth-schemas";
import { validate } from "@/lib/validation";
import type { Result } from "@/types/result";

export function createProfileService({ repos }: { repos: Pick<Repositories, "profiles"> }) {
  return {
    get(userId: string): Promise<Result<Profile>> {
      return repos.profiles.getByUserId(userId);
    },

    async update(userId: string, input: unknown): Promise<Result<Profile>> {
      const parsed = validate(profileUpdateSchema, input);
      if (!parsed.ok) return parsed;
      return repos.profiles.update(userId, parsed.value);
    },
  };
}

export type ProfileService = ReturnType<typeof createProfileService>;
