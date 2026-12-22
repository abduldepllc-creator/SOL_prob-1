import { z } from "zod";

export const signInSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address.")),
  password: z.string().min(1, "Enter your password.").max(200, "Password is too long."),
});

export const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(1, "Enter your name.").max(80, "Keep your name under 80 characters."),
  phone: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v ? v : null))
    .pipe(
      z
        .string()
        .regex(/^\+?[0-9][0-9\s-]{6,18}$/, "Enter a valid phone number, e.g. 0300 1234567.")
        .nullable(),
    ),
});

export type SignInInput = z.output<typeof signInSchema>;
