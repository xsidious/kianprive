import { NextResponse } from "next/server";
import { z } from "zod";
import bcrypt from "bcryptjs";
import { requireAdminAccess } from "@/lib/admin-guard";
import { prisma } from "@/lib/prisma";
import { generatePartnerCode, writeAuditLog } from "@/lib/partners";
import { attachNetworkProfile } from "@/lib/network-profile";
import { BCRYPT_COST, formatAccountCreateError, strongPasswordSchema } from "@/lib/auth-security";
import { PASSWORD_HINT } from "@/lib/password-policy";

const createSchema = z.object({
  name: z.string().trim().min(2, "Name must be at least 2 characters."),
  email: z.string().trim().email("Enter a valid email."),
  password: z.string().optional(),
  displayName: z.string().trim().min(2, "Display name must be at least 2 characters."),
  legalName: z.string().optional(),
  type: z.enum(["CLINICAL", "BRAND", "BOTH", "AMBASSADOR", "PROVIDER"]).default("CLINICAL"),
  specialty: z.string().optional(),
  specialtyTags: z.array(z.string()).optional(),
  phone: z.string().optional(),
  defaultServiceCommissionPct: z.coerce.number().min(0).max(100).optional(),
  defaultProductCommissionPct: z.coerce.number().min(0).max(100).optional(),
  status: z.enum(["INVITED", "ACTIVE", "SUSPENDED"]).optional(),
});

export async function GET() {
  const access = await requireAdminAccess();
  if (!access.ok) return access.response;

  const partners = await prisma.partnerProfile.findMany({
    where: { type: { notIn: ["AMBASSADOR", "PROVIDER"] } },
    include: {
      user: { select: { id: true, email: true, name: true, role: true } },
      serviceAssignments: true,
      productAssignments: true,
      _count: { select: { bookings: true, commissionEntries: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  return NextResponse.json({ partners });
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
    const partnerType = parsed.data.type === "AMBASSADOR" || parsed.data.type === "PROVIDER" ? "CLINICAL" : parsed.data.type;
    const attached = await attachNetworkProfile({
      userId: existing.id,
      type: partnerType,
      displayName: parsed.data.displayName,
      legalName: parsed.data.legalName,
      specialty: parsed.data.specialty,
      phone: parsed.data.phone,
      status: parsed.data.status ?? "INVITED",
      defaultServiceCommissionPct: parsed.data.defaultServiceCommissionPct ?? 20,
      defaultProductCommissionPct: parsed.data.defaultProductCommissionPct ?? 10,
    });
    if (!attached.created) {
      return NextResponse.json({ error: "This person is already a partner." }, { status: 409 });
    }
    await writeAuditLog({
      userId: access.userId,
      action: "partner.attach",
      entityType: "PartnerProfile",
      entityId: attached.profile.id,
      metadata: { email: existing.email, partnerCode: attached.profile.partnerCode },
    });
    return NextResponse.json({ partner: attached.profile, attachedToExistingUser: true }, { status: 201 });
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

  const passwordHash = await bcrypt.hash(passwordCheck.data, BCRYPT_COST);
  let partnerCode = generatePartnerCode(parsed.data.displayName);
  while (await prisma.partnerProfile.findUnique({ where: { partnerCode } })) {
    partnerCode = generatePartnerCode(parsed.data.displayName);
  }

  const partner = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        passwordHash,
        mustSetPassword: true,
        role: parsed.data.type === "AMBASSADOR" ? "AMBASSADOR" : parsed.data.type === "PROVIDER" ? "PROVIDER" : "PARTNER",
      },
    });
    return tx.partnerProfile.create({
      data: {
        userId: user.id,
        displayName: parsed.data.displayName,
        legalName: parsed.data.legalName,
        type: parsed.data.type,
        specialty: parsed.data.specialty,
        specialtyTags: parsed.data.specialtyTags ?? [],
        phone: parsed.data.phone,
        partnerCode,
        status: parsed.data.status ?? "INVITED",
        defaultServiceCommissionPct: parsed.data.defaultServiceCommissionPct ?? 20,
        defaultProductCommissionPct: parsed.data.defaultProductCommissionPct ?? 10,
      },
      include: { user: { select: { id: true, email: true, name: true } } },
    });
  });

  await writeAuditLog({
    userId: access.userId,
    action: "partner.create",
    entityType: "PartnerProfile",
    entityId: partner.id,
    metadata: { email: partner.user.email, partnerCode: partner.partnerCode },
  });

  return NextResponse.json({ partner }, { status: 201 });
}
