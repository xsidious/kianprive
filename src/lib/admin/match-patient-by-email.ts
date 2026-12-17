import { prisma } from "@/lib/prisma";
import type { PatientEmailMatch } from "@/lib/admin/patient-deep-links";

export type { PatientEmailMatch };

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

/** Batch-match booking emails to latest intake + member user (case-insensitive). */
export async function matchPatientsByEmails(emails: string[]): Promise<Map<string, PatientEmailMatch>> {
  const normalized = [...new Set(emails.map(normalizeEmail).filter(Boolean))];
  const result = new Map<string, PatientEmailMatch>();
  for (const email of normalized) {
    result.set(email, { matchedIntakeId: null, matchedUserId: null });
  }
  if (!normalized.length) return result;

  const [intakes, users] = await Promise.all([
    prisma.therapeuticsIntakeSubmission.findMany({
      where: {
        OR: normalized.map((email) => ({
          email: { equals: email, mode: "insensitive" as const },
        })),
      },
      select: { id: true, email: true, createdAt: true },
      orderBy: { createdAt: "desc" },
    }),
    prisma.user.findMany({
      where: {
        OR: normalized.map((email) => ({
          email: { equals: email, mode: "insensitive" as const },
        })),
      },
      select: { id: true, email: true },
    }),
  ]);

  for (const intake of intakes) {
    const key = normalizeEmail(intake.email);
    const row = result.get(key);
    if (!row || row.matchedIntakeId) continue;
    row.matchedIntakeId = intake.id;
  }

  for (const user of users) {
    const key = normalizeEmail(user.email);
    const row = result.get(key);
    if (!row) continue;
    row.matchedUserId = user.id;
  }

  return result;
}

export function attachPatientMatches<T extends { email: string }>(
  rows: T[],
  matches: Map<string, PatientEmailMatch>,
): Array<T & PatientEmailMatch> {
  return rows.map((row) => {
    const match = matches.get(normalizeEmail(row.email)) ?? {
      matchedIntakeId: null,
      matchedUserId: null,
    };
    return { ...row, ...match };
  });
}
