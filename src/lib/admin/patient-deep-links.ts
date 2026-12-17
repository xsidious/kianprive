export type PatientEmailMatch = {
  matchedIntakeId: string | null;
  matchedUserId: string | null;
};

/** Invoice deep link: prefer intake id, else user:{id}. */
export function invoicePatientHref(match: PatientEmailMatch, email?: string) {
  if (match.matchedIntakeId) return `/admin/invoices?patient=${match.matchedIntakeId}`;
  if (match.matchedUserId) return `/admin/invoices?patient=user:${match.matchedUserId}`;
  const q = email?.trim() ? `?email=${encodeURIComponent(email.trim())}` : "";
  return `/admin/invoices${q}`;
}

export function therapyIntakeHref(match: PatientEmailMatch, email?: string) {
  if (match.matchedIntakeId) return `/admin/prescriptions?intake=${match.matchedIntakeId}`;
  const params = new URLSearchParams();
  if (email?.trim()) params.set("email", email.trim());
  params.set("hint", "no-intake");
  return `/admin/prescriptions?${params.toString()}`;
}

export function intakeOpenHref(match: PatientEmailMatch, email?: string) {
  if (match.matchedIntakeId) return `/admin/intake?open=${match.matchedIntakeId}`;
  const q = email?.trim() ? `?email=${encodeURIComponent(email.trim())}` : "";
  return `/admin/intake${q}`;
}
