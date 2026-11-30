import { NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { canAccessAdmin, canAccessProviderPortal } from "@/lib/rbac";
import { createPatientInvoice } from "@/lib/commerce/invoices";
import { prisma } from "@/lib/prisma";
import { writeAuditLog } from "@/lib/ops/audit";

const schema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().max(40).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
  preferredVendor: z.enum(["EVENTIDE", "PRESCRIBEUSA"]),
  shippingTotal: z.number().min(0).optional(),
  shippingAddress: z.object({
    line1: z.string().min(1).max(200),
    line2: z.string().max(200).optional().nullable(),
    city: z.string().min(1).max(100),
    state: z.string().min(2).max(40),
    postal: z.string().min(3).max(20),
  }),
  items: z
    .array(
      z.object({
        productId: z.string().min(1),
        quantity: z.number().int().min(1).max(50),
        unitPrice: z.number().min(0).optional(),
      }),
    )
    .min(1),
});

export async function POST(req: Request) {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  const role = session.user.role;
  if (!canAccessAdmin(role) && !canAccessProviderPortal(role, session.user.portals)) {
    return NextResponse.json({ error: "Providers and admin only." }, { status: 403 });
  }

  const parsed = schema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid order. Patient, ship-to, and at least one product are required." },
      { status: 400 },
    );
  }

  try {
    const created = await createPatientInvoice({
      ...parsed.data,
      preferredVendor: parsed.data.preferredVendor,
      createUser: true,
      createIntake: true,
      send: false,
      fulfillNow: true,
    });
    await writeAuditLog({
      userId: session.user.id,
      action: "provider.direct_pharmacy_order",
      entityType: "Order",
      entityId: created.id,
      metadata: {
        orderNumber: created.orderNumber,
        total: Number(created.total),
        distribution: "distribution" in created ? created.distribution : null,
      },
    });
    return NextResponse.json(
      {
        order: {
          id: created.id,
          orderNumber: created.orderNumber,
          total: Number(created.total),
          paymentStatus: created.paymentStatus,
        },
        distribution: "distribution" in created ? created.distribution : undefined,
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not place pharmacy order." },
      { status: 400 },
    );
  }
}

export async function GET() {
  const session = await auth();
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in required." }, { status: 401 });
  }
  const role = session.user.role;
  if (!canAccessAdmin(role) && !canAccessProviderPortal(role, session.user.portals)) {
    return NextResponse.json({ error: "Providers and admin only." }, { status: 403 });
  }

  const products = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      catalogKind: "CLINICAL",
      OR: [{ source: "EVENTIDE" }, { source: "PRESCRIBEUSA" }, { category: { startsWith: "Eventide" } }, { category: { startsWith: "PrescribeUSA" } }],
    },
    orderBy: [{ category: "asc" }, { title: "asc" }],
    select: {
      id: true,
      title: true,
      sku: true,
      category: true,
      form: true,
      strength: true,
      featuredImage: true,
      wholesalePrice: true,
      price: true,
      source: true,
    },
  });

  return NextResponse.json({
    products: products.map((p) => ({
      ...p,
      wholesalePrice: p.wholesalePrice != null ? Number(p.wholesalePrice) : 0,
      price: Number(p.price),
      suggestedPrice:
        p.wholesalePrice != null && Number(p.wholesalePrice) > 0
          ? Math.round(Number(p.wholesalePrice) * 2 * 100) / 100
          : Number(p.price) || 0,
    })),
  });
}
