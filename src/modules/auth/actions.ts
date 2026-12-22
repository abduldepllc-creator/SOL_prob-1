"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { HOME_AFTER_LOGIN, LOGIN_PATH } from "@/config/routes";
import { errorState, formDataToObject, type FormState } from "@/lib/forms";
import { getServices } from "@/services";

import { requireUser } from "./server";

export async function signInAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const result = await getServices().auth.signIn(formDataToObject(formData));
  if (!result.ok) return errorState(result.error);
  redirect(HOME_AFTER_LOGIN);
}

export async function signInAsDemoAction(): Promise<FormState> {
  const result = await getServices().auth.signInAsDemo();
  if (!result.ok) return errorState(result.error);
  redirect(HOME_AFTER_LOGIN);
}

export async function signOutAction(): Promise<void> {
  await getServices().auth.signOut();
  redirect(LOGIN_PATH);
}

export async function updateProfileAction(_prev: FormState, formData: FormData): Promise<FormState> {
  const user = await requireUser();
  const result = await getServices().profiles.update(user.id, formDataToObject(formData));
  if (!result.ok) return errorState(result.error);
  revalidatePath("/", "layout");
  return { status: "success", message: "Profile saved." };
}
