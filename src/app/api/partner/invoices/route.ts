import { NextResponse } from "next/server";
import { z } from "zod";
import { createPatientInvoice } from "@/lib/commerce/invoices";
import { getShippingConfig } from "@/lib/commerce/shipping";
import {
  PARTNER_SITES,
  authorizePartnerIntake,
  type PartnerSite,
} from "@/lib/intake/partner-intake-schema";
import { notifyPartnerTherapySent } from "@/lib/intake/partner-status-sync";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";

const createSchema = z.object({
  site: z.enum(PARTNER_SITES),
  fullName: z.string().min(2).max(120),
  email: z.string().email(),
  phone: z.string().max(40).optional().nullable(),
  notes: z.string().max(4000).optional().nullable(),
  externalRef: z.string().max(120).optional().nullable(),
  referralCode: z.string().max(64).optional().nullable(),
  preferredVendor: z.enum(["EVENTIDE", "PRESCRIBEUSA"]).optional(),
  shippingTotal: z.number().min(0).optional(),
  send: z.boolean().optional().default(true),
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
        productId: z.string().min(1).optional(),
        sku: z.string().min(1).optional(),
        quantity: z.number().int().min(1).max(50),
        unitPrice: z.number().min(0).optional(),
      }),
    )
    .min(1),
});

function vendorOf(product: { source: string | null; category: string | null; sku: string | null }) {
  if (
    String(product.source || "").toUpperCase() === "PRESCRIBEUSA" ||
    /^PrescribeUSA/i.test(String(product.category || "")) ||
    /^PUSA-/i.test(String(product.sku || ""))
  ) {
    return "PRESCRIBEUSA" as const;
  }
  return "EVENTIDE" as const;
}

/** Partner clinic catalog — KIAN sell prices for payment-link invoices. */
export async function GET(request: Request) {
  const siteHeader = (request.headers.get("x-wt-partner-site") ||
    request.headers.get("x-partner-site") ||
    new URL(request.url).searchParams.get("site") ||
    "") as PartnerSite;
  if (!PARTNER_SITES.includes(siteHeader)) {
    return NextResponse.json({ ok: false, error: "Valid partner site is required." }, { status: 400 });
  }
  if (!authorizePartnerIntake(request, siteHeader)) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  const shipping = await getShippingConfig();
  // No row cap: a cap sorted by category silently dropped every PrescribeUSA product.
  // Bloodwork, exosome, and devices are staff-fulfilled (KIAN pay link), not clinic pharmacy lines.
  const allProducts = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      sku: { not: null },
      AND: [{ OR: [{ source: null }, { source: { notIn: ["LAB", "EXOSOME", "EQUIPMENT"] } }] }],
    },
    orderBy: [{ category: "asc" }, { title: "asc" }],
  });
  // Never offer an unpriced line — an invoice needs a price above $0.
  const products = allProducts.filter(
    (product) => Number(product.price) > 0 || Number(product.wholesalePrice ?? 0) > 0,
  );

  const origin = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");
  const absoluteImage = (src: string | null) => {
    if (!src) return null;
    if (/^https?:\/\//i.test(src)) return src;
    return `${origin}${src.startsWith("/") ? "" : "/"}${src}`;
  };

  return NextResponse.json({
    ok: true,
    site: siteHeader,
    shippingFlatRate: shipping.flatRate,
    products: products.map((product) => {
      const wholesale = product.wholesalePrice != null ? Number(product.wholesalePrice) : 0;
      const sell = Number(product.price) > 0 ? Number(product.price) : wholesale;
      return {
        id: product.id,
        image: absoluteImage(product.featuredImage),
        sku: product.sku,
        name: product.title,
        title: product.title,
        category: product.category,
        form: product.form,
        strength: product.strength,
        priceCents: Math.round(sell * 100),
        price: sell,
        wholesalePrice: wholesale,
        vendor: vendorOf(product),
        source: product.source,
        description: product.description,
      };
    }),
  });
}

/** Create unpaid KP-INV on KIAN, email patient payment link, attribute to partner site. */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as unknown;
  const parsed = createSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: parsed.error.issues[0]?.message || "Invalid payload." },
      { status: 400 },
    );
  }

  const data = parsed.data;
  if (!authorizePartnerIntake(request, data.site)) {
    return NextResponse.json({ ok: false, error: "Unauthorized." }, { status: 401 });
  }

  for (const item of data.items) {
    if (!item.productId && !item.sku) {
      return NextResponse.json({ ok: false, error: "Each item needs productId or sku." }, { status: 400 });
    }
  }

  try {
    const shipping = await getShippingConfig();
    const invoice = await createPatientInvoice({
      fullName: data.fullName,
      email: data.email,
      phone: data.phone,
      notes: data.notes,
      items: data.items.map((item) => ({
        productId: item.productId,
        sku: item.sku,
        quantity: item.quantity,
        unitPrice: item.unitPrice,
      })),
      send: data.send !== false,
      fulfillNow: false,
      preferredVendor: data.preferredVendor,
      shippingTotal: data.shippingTotal ?? shipping.flatRate,
      shippingAddress: data.shippingAddress,
      partnerSite: data.site,
      externalRef: data.externalRef,
      referralCode: data.referralCode,
      createUser: true,
      createIntake: true,
    });

    if (invoice.intakeSubmissionId && invoice.paymentUrl) {
      await notifyPartnerTherapySent({
        intakeSubmissionId: invoice.intakeSubmissionId,
        paymentUrl: invoice.paymentUrl,
        orderNumber: invoice.orderNumber,
        totalCents: Math.round(Number(invoice.total) * 100),
        therapyItems: invoice.items.map((item) => ({
          title: item.title,
          quantity: item.quantity,
          lineTotalCents: Math.round(Number(item.lineTotal) * 100),
        })),
      });
    }

    return NextResponse.json({
      ok: true,
      orderId: invoice.id,
      orderNumber: invoice.orderNumber,
      paymentUrl: invoice.paymentUrl,
      paymentTokenExpiresAt: invoice.paymentTokenExpiresAt,
      total: Number(invoice.total),
      totalCents: Math.round(Number(invoice.total) * 100),
      emailSent: data.send === false ? false : Boolean(invoice.emailSent),
      site: data.site,
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Invoice create failed." },
      { status: 400 },
    );
  }
}
