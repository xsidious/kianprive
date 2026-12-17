import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireAdminAccess } from "@/lib/admin-guard";
import { attachPatientMatches, matchPatientsByEmails } from "@/lib/admin/match-patient-by-email";
import { getBookingOptionIds } from "@/lib/services/booking-options";
import { createProviderBooking } from "@/lib/provider/create-provider-booking";

export async function GET() {
  const guard = await requireAdminAccess();
  if (!guard.ok) return guard.response;

  const bookings = await prisma.bookingRequest.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  const matches = await matchPatientsByEmails(bookings.map((b) => b.email));
  return NextResponse.json({ bookings: attachPatientMatches(bookings, matches) });
}

const createSchema = z.object({
  fullName: z.string().min(2),
  email: z.string().email(),
  phone: z.string().min(5),
  preferredLocation: z.string().min(1).default("Clinic"),
  serviceIds: z.array(z.string().min(1)).min(1),
  scheduledSlotId: z.string().min(1),
  timezone: z.string().optional(),
  notes: z.string().max(5000).optional(),
  partnerNotes: z.string().max(5000).optional(),
  patientDateOfBirth: z.string().max(40).optional(),
  partnerId: z.string().min(1).optional().nullable(),
});

export async function POST(req: Request) {
  const guard = await requireAdminAccess();
  if (!guard.ok) return guard.response;

  const body = await req.json().catch(() => null);
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid booking request." }, { status: 400 });
  }

  const catalog = new Set(getBookingOptionIds());
  for (const id of parsed.data.serviceIds) {
    if (!catalog.has(id)) {
      return NextResponse.json({ error: `Unknown service: ${id}` }, { status: 400 });
    }
  }

  let partnerId: string | null = parsed.data.partnerId?.trim() || null;
  if (partnerId) {
    const partner = await prisma.partnerProfile.findFirst({
      where: { id: partnerId, type: { in: ["PROVIDER", "AMBASSADOR"] } },
      select: { id: true },
    });
    if (!partner) {
      return NextResponse.json({ error: "Selected provider / ambassador was not found." }, { status: 400 });
    }
  }

  const result = await createProviderBooking({
    partnerId,
    authorUserId: guard.userId!,
    fullName: parsed.data.fullName,
    email: parsed.data.email.trim().toLowerCase(),
    phone: parsed.data.phone,
    preferredLocation: parsed.data.preferredLocation,
    serviceIds: parsed.data.serviceIds,
    scheduledSlotId: parsed.data.scheduledSlotId,
    timezone: parsed.data.timezone,
    notes: parsed.data.notes,
    partnerNotes: parsed.data.partnerNotes,
    patientDateOfBirth: parsed.data.patientDateOfBirth,
    source: "admin_portal",
  });

  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }

  return NextResponse.json({ ok: true, booking: result.booking });
}
