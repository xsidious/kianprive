import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin-guard";
import { attachPatientMatches, matchPatientsByEmails } from "@/lib/admin/match-patient-by-email";
import { CONSULTATION_SERVICE_SLUGS, bookingHasConsultation, bookingHasTelemedicine } from "@/lib/consultations";
import { prisma } from "@/lib/prisma";

/** Admin: all practitioner consultations & telemedicine bookings with provider attribution. */
export async function GET(req: Request) {
  const access = await requireAdminAccess();
  if (!access.ok) return access.response;

  const { searchParams } = new URL(req.url);
  const providerId = searchParams.get("providerId") ?? undefined;
  const status = searchParams.get("status") ?? undefined;
  const kind = searchParams.get("kind") ?? "all"; // all | telemedicine | consultation
  const bookingId = searchParams.get("id") ?? undefined;

  const bookings = await prisma.bookingRequest.findMany({
    where: {
      ...(bookingId ? { id: bookingId } : {}),
      ...(providerId ? { partnerId: providerId } : {}),
      ...(status ? { status: status as "PENDING" | "CONFIRMED" | "COMPLETED" | "CANCELED" } : {}),
      OR: [
        { serviceIds: { hasSome: [...CONSULTATION_SERVICE_SLUGS] } },
        { partner: { type: "PROVIDER" } },
      ],
    },
    include: {
      partner: {
        select: {
          id: true,
          displayName: true,
          partnerCode: true,
          type: true,
          specialty: true,
          user: { select: { email: true } },
        },
      },
    },
    orderBy: [{ scheduledStart: "desc" }, { createdAt: "desc" }],
    take: 500,
  });

  const filtered = bookings.filter((b) => {
    if (bookingId) return b.id === bookingId;
    if (kind === "telemedicine") return bookingHasTelemedicine(b.serviceIds);
    if (kind === "consultation") return bookingHasConsultation(b.serviceIds);
    return true;
  });

  const matches = await matchPatientsByEmails(filtered.map((b) => b.email));
  const withPatients = attachPatientMatches(filtered, matches);

  const providers = await prisma.partnerProfile.findMany({
    where: { type: "PROVIDER" },
    select: { id: true, displayName: true, partnerCode: true, status: true },
    orderBy: { displayName: "asc" },
  });

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const stats = {
    total: withPatients.length,
    pending: withPatients.filter((b) => b.status === "PENDING").length,
    confirmed: withPatients.filter((b) => b.status === "CONFIRMED").length,
    completed: withPatients.filter((b) => b.status === "COMPLETED").length,
    telemedicine: withPatients.filter((b) => bookingHasTelemedicine(b.serviceIds)).length,
    unassigned: withPatients.filter((b) => !b.partnerId).length,
    completedMtd: withPatients.filter(
      (b) => b.status === "COMPLETED" && b.updatedAt >= monthStart,
    ).length,
  };

  return NextResponse.json({ bookings: withPatients, providers, stats });
}
