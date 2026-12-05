import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { requireAdminAccess } from "@/lib/admin-guard";
import { providerBookingLinks } from "@/lib/provider";
import { prisma } from "@/lib/prisma";
import { generatePartnerCode, writeAuditLog } from "@/lib/partners";
import { attachNetworkProfile } from "@/lib/network-profile";
import { getBookingOptionIds } from "@/lib/services/booking-options";
import { BCRYPT_COST, formatAccountCreateError, strongPasswordSchema } from "@/lib/auth-security";
import { PASSWORD_HINT } from "@/lib/password-policy";

const assignmentSchema = z.object({
  serviceSlug: z.string().min(1),
  active: z.boolean().optional(),
  commissionPct: z.number().min(0).max(100).nullable().optional(),
});

const createSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid email."),
  password: z.string().optional(),
  displayName: z.string().trim().min(2, "Display name must be at least 2 characters."),
  phone: z.string().optional(),
  specialty: z.string().optional(),
  defaultServiceCommissionPct: z.coerce.number().min(0).max(100).optional(),
  defaultProductCommissionPct: z.coerce.number().min(0).max(100).optional(),
  status: z.enum(["INVITED", "ACTIVE", "SUSPENDED"]).optional(),
  serviceAssignments: z.array(assignmentSchema).optional(),
});

export async function GET() {
  const access = await requireAdminAccess();
  if (!access.ok) return access.response;

  let providers;
  try {
    providers = await prisma.partnerProfile.findMany({
      where: { type: "PROVIDER" },
      include: {
        user: { select: { id: true, email: true, name: true, role: true } },
        serviceAssignments: true,
        productAssignments: true,
        _count: { select: { bookings: true, commissionEntries: true } },
      },
      orderBy: { createdAt: "desc" },
    });
  } catch (error) {
    console.error("[admin/providers] Enum migration required:", error);
    return NextResponse.json(
      {
        error:
          'Database is missing the PROVIDER enum. Run in Neon SQL Editor: ALTER TYPE "Role" ADD VALUE IF NOT EXISTS \'PROVIDER\'; ALTER TYPE "PartnerType" ADD VALUE IF NOT EXISTS \'PROVIDER\';',
        providers: [],
        serviceOptions: getBookingOptionIds(),
      },
      { status: 503 },
    );
  }

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);

  const withStats = await Promise.all(
    providers.map(async (provider) => {
      const [visitsMtd, completedVisits, eligible] = await Promise.all([
        prisma.bookingRequest.count({
          where: { partnerId: provider.id, createdAt: { gte: monthStart } },
        }),
        prisma.bookingRequest.count({
          where: { partnerId: provider.id, status: "COMPLETED" },
        }),
        prisma.commissionLedgerEntry.aggregate({
          where: { partnerId: provider.id, sourceType: "SERVICE", status: "ELIGIBLE" },
          _sum: { commissionAmount: true },
        }),
      ]);

      return {
        ...provider,
        links: providerBookingLinks(provider.partnerCode),
        stats: {
          visitsMtd,
          completedVisits,
          totalBookings: provider._count.bookings,
          eligibleCommission: Number(eligible._sum.commissionAmount ?? 0),
        },
      };
    }),
  );

  return NextResponse.json({
    providers: withStats,
    serviceOptions: getBookingOptionIds(),
  });
}

export async function POST(req: Request) {
  const access = await requireAdminAccess();
  if (!access.ok) return access.response;

  const body = await req.json();
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: formatAccountCreateError(
          parsed.error,
          "Name, email, and display name are required. Temporary password needs 12+ characters with upper/lower case, a number, and a symbol.",
        ),
        details: parsed.error.flatten(),
      },
      { status: 400 },
    );
  }

  const existing = await prisma.user.findUnique({ where: { email: parsed.data.email.toLowerCase() } });
  if (existing) {
    const attached = await attachNetworkProfile({
      userId: existing.id,
      type: "PROVIDER",
      displayName: parsed.data.displayName,
      phone: parsed.data.phone,
      specialty: parsed.data.specialty,
      status: parsed.data.status ?? "ACTIVE",
      defaultServiceCommissionPct: parsed.data.defaultServiceCommissionPct ?? 20,
      defaultProductCommissionPct: parsed.data.defaultProductCommissionPct ?? 10,
    });
    if (!attached.created) {
      return NextResponse.json({ error: "This person is already a practitioner." }, { status: 409 });
    }
    if (parsed.data.serviceAssignments?.length) {
      await prisma.partnerServiceAssignment.createMany({
        data: parsed.data.serviceAssignments.map((assignment) => ({
          partnerId: attached.profile.id,
          serviceSlug: assignment.serviceSlug,
          active: assignment.active ?? true,
          commissionPct: assignment.commissionPct ?? null,
        })),
      });
    }
    await writeAuditLog({
      userId: access.userId,
      action: "provider.attach",
      entityType: "PartnerProfile",
      entityId: attached.profile.id,
      metadata: { email: existing.email, partnerCode: attached.profile.partnerCode },
    });
    return NextResponse.json({ provider: attached.profile, attachedToExistingUser: true }, { status: 201 });
  }

  const passwordCheck = strongPasswordSchema.safeParse(parsed.data.password ?? "");
  if (!passwordCheck.success) {
    return NextResponse.json(
      {
        error: formatAccountCreateError(passwordCheck.error, PASSWORD_HINT),
        details: passwordCheck.error.flatten(),
      },
      { status: 400 },
    );
  }

  try {
    const passwordHash = await bcrypt.hash(passwordCheck.data, BCRYPT_COST);
    let partnerCode = generatePartnerCode(parsed.data.displayName);
    while (await prisma.partnerProfile.findUnique({ where: { partnerCode } })) {
      partnerCode = generatePartnerCode(parsed.data.displayName);
    }

    const provider = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        passwordHash,
        mustSetPassword: true,
        role: "PROVIDER",
      },
    });
    const profile = await tx.partnerProfile.create({
      data: {
        userId: user.id,
        displayName: parsed.data.displayName,
        type: "PROVIDER",
        specialty: parsed.data.specialty,
        phone: parsed.data.phone,
        partnerCode,
        status: parsed.data.status ?? "ACTIVE",
        defaultServiceCommissionPct: parsed.data.defaultServiceCommissionPct ?? 20,
        defaultProductCommissionPct: parsed.data.defaultProductCommissionPct ?? 10,
        onboardingComplete: true,
      },
    });

    const assignments = parsed.data.serviceAssignments ?? [];
    if (assignments.length) {
      await tx.partnerServiceAssignment.createMany({
        data: assignments.map((a) => ({
          partnerId: profile.id,
          serviceSlug: a.serviceSlug,
          active: a.active ?? true,
          commissionPct: a.commissionPct ?? null,
        })),
      });
    }

    return tx.partnerProfile.findUniqueOrThrow({
      where: { id: profile.id },
      include: {
        user: { select: { id: true, email: true, name: true, role: true } },
        serviceAssignments: true,
      },
    });
    });

    await writeAuditLog({
      userId: access.userId,
      action: "provider.create",
      entityType: "PartnerProfile",
      entityId: provider.id,
      metadata: { email: provider.user.email, partnerCode: provider.partnerCode },
    });

    return NextResponse.json(
      {
        provider: {
          ...provider,
          links: providerBookingLinks(provider.partnerCode),
        },
      },
      { status: 201 },
    );
  } catch (error) {
    console.error("[admin/providers] create failed:", error);
    const message = error instanceof Error ? error.message : "Could not create practitioner.";
    if (/invalid input value for enum/i.test(message)) {
      return NextResponse.json(
        {
          error:
            'Database is missing the PROVIDER role. In Neon SQL Editor run: ALTER TYPE "Role" ADD VALUE IF NOT EXISTS \'PROVIDER\'; ALTER TYPE "PartnerType" ADD VALUE IF NOT EXISTS \'PROVIDER\';',
        },
        { status: 503 },
      );
    }
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
