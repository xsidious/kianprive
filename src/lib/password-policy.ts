import { z } from "zod";

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_HINT =
  "At least 12 characters with upper and lower case, a number, and a symbol.";

export function assertStrongPassword(password: string) {
  if (password.length < PASSWORD_MIN_LENGTH) {
    return { ok: false as const, error: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.` };
  }
  if (password.length > 128) {
    return { ok: false as const, error: "Password is too long." };
  }
  if (!/[a-z]/.test(password) || !/[A-Z]/.test(password)) {
    return { ok: false as const, error: "Password needs upper and lower case letters." };
  }
  if (!/[0-9]/.test(password)) {
    return { ok: false as const, error: "Password needs at least one number." };
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    return { ok: false as const, error: "Password needs at least one symbol." };
  }
  const lowered = password.toLowerCase();
  if (
    ["password", "kianprive", "kian", "wellnesstech", "1234567890", "qwertyuiop"].some((w) =>
      lowered.includes(w),
    )
  ) {
    return { ok: false as const, error: "Choose a less common password." };
  }
  return { ok: true as const };
}

export const strongPasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH)
  .max(128)
  .superRefine((value, ctx) => {
    const check = assertStrongPassword(value);
    if (!check.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: check.error });
    }
  });

/** Prefer password / field-specific messages over a vague “check all fields” banner. */
export function formatAccountCreateError(error: z.ZodError, fallback: string) {
  const passwordIssue = error.issues.find((issue) => issue.path[0] === "password" || issue.path.length === 0);
  if (passwordIssue?.message) {
    if (/password|characters|symbol|upper|lower|number|common/i.test(passwordIssue.message)) {
      return passwordIssue.message;
    }
  }
  const flattened = error.flatten();
  const fieldErrors = flattened.fieldErrors;
  if (fieldErrors.password?.length) {
    return fieldErrors.password[0] || PASSWORD_HINT;
  }
  const firstField = Object.entries(fieldErrors).find(([, messages]) => messages?.length);
  if (firstField) {
    const [field, messages] = firstField;
    const label =
      field === "displayName"
        ? "Display name"
        : field === "name"
          ? "Name"
          : field === "email"
            ? "Email"
            : field;
    return `${label}: ${messages?.[0] || "is invalid."}`;
  }
  if (flattened.formErrors[0]) return flattened.formErrors[0];
  return fallback;
}
