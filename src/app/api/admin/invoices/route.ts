import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAdminAccess } from "@/lib/admin-guard";
import { prisma } from "@/lib/prisma";
import { createPatientInvoice, sendInvoiceEmail } from "@/lib/commerce/invoices";
import { issueOrderPaymentToken } from "@/lib/commerce/payment-link";
import { writeAuditLog } from "@/lib/ops/audit";
import { getShippingConfig } from "@/lib/commerce/shipping";
import { getPricingConfig, serializeProductWithVendorPricing } from "@/lib/commerce/vendor-pricing";

const createSchema = z.object({
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().max(40).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
  intakeSubmissionId: z.string().optional().nullable(),
  createUser: z.boolean().optional().default(true),
  createIntake: z.boolean().optional().default(true),
  send: z.boolean().optional().default(true),
  /** Skip patient pay link — mark paid and forward to Eventide / PrescribeUSA via WT. */
  fulfillNow: z.boolean().optional().default(false),
  preferredVendor: z.enum(["EVENTIDE", "PRESCRIBEUSA"]).optional(),
  shippingTotal: z.number().min(0).optional(),
  shippingAddress: z
    .object({
      line1: z.string().min(1).max(200),
      line2: z.string().max(200).optional().nullable(),
      city: z.string().min(1).max(100),
      state: z.string().min(2).max(40),
      postal: z.string().min(3).max(20),
    })
    .optional()
    .nullable(),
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

function serializeInvoice(order: {
  id: string;
  orderNumber: string;
  email: string | null;
  phone: string | null;
  notes: string | null;
  total: unknown;
  paymentStatus: string;
  status: string;
  createdAt: Date;
  paymentToken: string | null;
  paymentTokenExpiresAt: Date | null;
  distributionOrderId?: string | null;
  distributionStatus?: string | null;
  eventideOrderId?: string | null;
  distributionSyncError?: string | null;
  items: Array<{ id: string; title: string; quantity: number; unitPrice: unknown; lineTotal: unknown }>;
  intakeSubmission: { id: string; fullName: string } | null;
  vendorPayables: Array<{
    id: string;
    status: string;
    amount: unknown;
    reference: string;
    vendor: { name: string };
  }>;
  paymentUrl?: string | null;
}) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    email: order.email,
    phone: order.phone,
    notes: order.notes,
    total: Number(order.total),
    paymentStatus: order.paymentStatus,
    status: order.status,
    createdAt: order.createdAt,
    paymentTokenExpiresAt: order.paymentTokenExpiresAt,
    patientName: order.intakeSubmission?.fullName ?? null,
    distributionOrderId: order.distributionOrderId ?? null,
    distributionStatus: order.distributionStatus ?? null,
    eventideOrderId: order.eventideOrderId ?? null,
    distributionSyncError: order.distributionSyncError ?? null,
    items: order.items.map((item) => ({
      ...item,
      unitPrice: Number(item.unitPrice),
      lineTotal: Number(item.lineTotal),
    })),
    vendorPayables: order.vendorPayables.map((payable) => ({
      ...payable,
      amount: Number(payable.amount),
    })),
    paymentUrl: order.paymentUrl ?? null,
  };
}

const invoiceInclude = {
  items: true,
  intakeSubmission: { select: { id: true, fullName: true } },
  vendorPayables: { include: { vendor: { select: { name: true } } } },
} as const;

export async function GET() {
  const guard = await requireAdminAccess();
  if (!guard.ok) return guard.response;

  const [orders, intakes, members, products, vendors, shipping, pricing] = await Promise.all([
    prisma.order.findMany({
      where: {
        OR: [
          { orderNumber: { startsWith: "KP-INV-" } },
          { orderNumber: { startsWith: "KP-THERAPY-" } },
          { orderNumber: { startsWith: "KP-RX-" } },
          { paymentToken: { not: null } },
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 80,
      include: invoiceInclude,
    }),
    prisma.therapeuticsIntakeSubmission.findMany({
      orderBy: { createdAt: "desc" },
      take: 80,
      select: { id: true, fullName: true, email: true, phone: true, status: true },
    }),
    prisma.user.findMany({
      where: { role: { in: ["MEMBER", "GUEST"] } },
      orderBy: { updatedAt: "desc" },
      take: 120,
      select: { id: true, name: true, email: true, role: true },
    }),
    prisma.product.findMany({
      where: { status: "ACTIVE" },
      orderBy: [{ catalogKind: "asc" }, { category: "asc" }, { title: "asc" }],
      include: {
        vendor: { select: { id: true, name: true } },
        vendorOffers: { include: { vendor: { select: { id: true, name: true } } } },
      },
      // source/category/sku included by default for Eventide vs PrescribeUSA filtering
    }),
    prisma.vendor.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }),
    getShippingConfig(),
    getPricingConfig(),
  ]);

  const intakeEmails = new Set(intakes.map((row) => row.email.toLowerCase()));
  const patients = [
    ...intakes.map((row) => ({
      id: row.id,
      fullName: row.fullName,
      email: row.email,
      phone: row.phone,
      status: row.status,
      source: "intake" as const,
    })),
    ...members
      .filter((row) => row.email && !intakeEmails.has(row.email.toLowerCase()))
      .map((row) => ({
        id: `user:${row.id}`,
        fullName: row.name || row.email,
        email: row.email,
        phone: "",
        status: row.role,
        source: "user" as const,
      })),
  ];

  return NextResponse.json({
    invoices: orders.map((order) =>
      serializeInvoice({
        ...order,
        paymentUrl: order.paymentToken ? `/pay/${order.paymentToken}` : null,
      }),
    ),
    patients,
    products: products.map((product) => serializeProductWithVendorPricing(product, shipping, pricing)),
    categories: [...new Set(products.map((product) => product.category).filter(Boolean))] as string[],
    vendors,
    shipping,
    pricing,
  });
}

export async function POST(req: Request) {
  const guard = await requireAdminAccess();
  if (!guard.ok) return guard.response;
  const parsed = createSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid invoice. Check patient, email, and products." }, { status: 400 });
  }

  try {
    const created = await createPatientInvoice(parsed.data);
    await writeAuditLog({
      userId: guard.userId,
      action: "invoice.create",
      entityType: "Order",
      entityId: created.id,
      metadata: { orderNumber: created.orderNumber, total: Number(created.total), sent: parsed.data.send !== false },
    });
    return NextResponse.json(
      {
        invoice: created,
        paymentUrl: created.paymentUrl,
        distribution: "distribution" in created ? created.distribution : undefined,
      },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Could not create invoice." },
      { status: 400 },
    );
  }
}

export async function PATCH(req: Request) {
  const guard = await requireAdminAccess();
  if (!guard.ok) return guard.response;
  const body = z
    .object({
      orderId: z.string().min(1),
      action: z.enum(["send"]),
    })
    .safeParse(await req.json());
  if (!body.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id: body.data.orderId },
    include: { intakeSubmission: { select: { fullName: true } } },
  });
  if (!order || !order.email) {
    return NextResponse.json({ error: "Invoice email is missing." }, { status: 400 });
  }
  if (order.paymentStatus === "PAID") {
    return NextResponse.json({ error: "This invoice is already paid." }, { status: 400 });
  }

  const issued = await issueOrderPaymentToken(order.id);
  await sendInvoiceEmail({
    to: order.email,
    fullName: order.intakeSubmission?.fullName || order.email,
    orderNumber: order.orderNumber,
    total: Number(order.total),
    paymentUrl: issued.paymentUrl,
    notes: order.notes,
  });

  return NextResponse.json({ paymentUrl: issued.paymentUrl });
}
