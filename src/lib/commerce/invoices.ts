import { Prisma, Role } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { emailWasDelivered, sendTransactionalEmail } from "@/lib/email";
import { buildInvoiceEmail } from "@/lib/email-templates";
import { issueOrderPaymentToken, orderPaymentUrl } from "@/lib/commerce/payment-link";
import { forwardPaidOrderToWellnessTech } from "@/lib/commerce/forward-distribution-order";

export async function createPatientInvoice(input: {
  fullName: string;
  email: string;
  phone?: string | null;
  notes?: string | null;
  intakeSubmissionId?: string | null;
  /** Create/link a MEMBER account when none exists for this email. */
  createUser?: boolean;
  /** Create a lightweight intake chart when none exists. */
  createIntake?: boolean;
  items: Array<{ productId?: string; sku?: string; quantity: number; unitPrice?: number }>;
  send?: boolean;
  /**
   * Staff desk: mark paid and forward to Wellness Tech / Eventide / PrescribeUSA
   * without waiting for patient checkout or a full clinical intake.
   */
  fulfillNow?: boolean;
  shippingAddress?: {
    line1?: string | null;
    line2?: string | null;
    city?: string | null;
    state?: string | null;
    postal?: string | null;
  } | null;
  shippingTotal?: number;
  /** Staff must choose Eventide or PrescribeUSA; all lines must match. */
  preferredVendor?: "EVENTIDE" | "PRESCRIBEUSA";
  /** Partner clinic attribution for WT org + webhooks after payment. */
  partnerSite?: string | null;
  externalRef?: string | null;
  referralCode?: string | null;
}) {
  if (!input.items.length) throw new Error("Add at least one product.");

  const productIds = [
    ...new Set(input.items.map((item) => item.productId?.trim()).filter(Boolean) as string[]),
  ];
  const skus = [...new Set(input.items.map((item) => item.sku?.trim()).filter(Boolean) as string[])];

  const skuLookup = [...new Set(skus.flatMap((sku) => [sku, sku.toUpperCase(), sku.toLowerCase()]))];
  const products = await prisma.product.findMany({
    where: {
      status: "ACTIVE",
      OR: [
        ...(productIds.length ? [{ id: { in: productIds } }] : []),
        ...(skuLookup.length ? [{ sku: { in: skuLookup } }] : []),
      ],
    },
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  const bySku = new Map(
    products
      .filter((product) => product.sku)
      .map((product) => [String(product.sku).trim().toUpperCase(), product]),
  );

  const resolvedItems = input.items.map((item) => {
    const byProductId = item.productId?.trim() ? byId.get(item.productId.trim()) : undefined;
    const bySkuMatch = item.sku?.trim() ? bySku.get(item.sku.trim().toUpperCase()) : undefined;
    const product = byProductId || bySkuMatch;
    if (!product) {
      throw new Error(`Unknown product: ${item.sku || item.productId || "missing"}`);
    }
    return {
      productId: product.id,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
    };
  });
  if (resolvedItems.length !== input.items.length) {
    throw new Error("One or more selected products are invalid.");
  }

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

  if (input.preferredVendor) {
    const mismatched = products.filter((product) => vendorOf(product) !== input.preferredVendor);
    if (mismatched.length) {
      throw new Error(
        `All products must be from ${input.preferredVendor === "PRESCRIBEUSA" ? "PrescribeUSA" : "Eventide"}. Remove: ${mismatched
          .map((p) => p.title)
          .slice(0, 3)
          .join(", ")}`,
      );
    }
  } else if (input.fulfillNow) {
    const vendors = new Set(products.map((product) => vendorOf(product)));
    if (vendors.size > 1) {
      throw new Error("Choose Eventide or PrescribeUSA — do not mix vendors on one pharmacy order.");
    }
  }

  const lineItems = resolvedItems.map((item) => {
    const product = byId.get(item.productId)!;
    const wholesale = product.wholesalePrice != null ? Number(product.wholesalePrice) : 0;
    const unit =
      item.unitPrice != null && item.unitPrice >= 0
        ? item.unitPrice
        : Number(product.price) > 0
          ? Number(product.price)
          : wholesale > 0
            ? wholesale
            : 0;
    const qty = Math.max(1, item.quantity);
    if (!input.fulfillNow && unit <= 0) {
      throw new Error(`Set a patient price for ${product.title} before invoicing.`);
    }
    return {
      productId: product.id,
      title: product.title,
      sku: product.sku,
      quantity: qty,
      unitPrice: unit,
      lineTotal: unit * qty,
    };
  });
  const subtotal = lineItems.reduce((sum, item) => sum + item.lineTotal, 0);
  const shippingTotal = Math.max(0, Number(input.shippingTotal) || 0);
  const total = subtotal + shippingTotal;
  const fulfillNow = Boolean(input.fulfillNow);
  const partnerSite = input.partnerSite?.trim() || null;
  const externalRef = input.externalRef?.trim() || null;
  const ship = input.shippingAddress
    ? {
        name: input.fullName.trim(),
        line1: input.shippingAddress.line1?.trim() || undefined,
        line2: input.shippingAddress.line2?.trim() || undefined,
        city: input.shippingAddress.city?.trim() || undefined,
        state: input.shippingAddress.state?.trim() || undefined,
        postal: input.shippingAddress.postal?.trim() || undefined,
      }
    : undefined;
  if ((fulfillNow || partnerSite) && (!ship?.line1 || !ship.city || !ship.state || !ship.postal)) {
    throw new Error("Ship-to address (street, city, state, ZIP) is required to send to pharmacy.");
  }

  const email = input.email.trim().toLowerCase();
  const fullName = input.fullName.trim();
  const phone = input.phone?.trim() || "";

  let user = await prisma.user.findUnique({ where: { email }, select: { id: true, name: true } });
  if (!user && input.createUser !== false) {
    user = await prisma.user.create({
      data: {
        email,
        name: fullName,
        role: Role.MEMBER,
        mustSetPassword: true,
        memberOnboardingComplete: false,
      },
      select: { id: true, name: true },
    });
  } else if (user && !user.name && fullName) {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { name: fullName },
      select: { id: true, name: true },
    });
  }

  let intake = input.intakeSubmissionId
    ? await prisma.therapeuticsIntakeSubmission.findUnique({
        where: { id: input.intakeSubmissionId },
        select: { id: true, email: true, phone: true, userId: true, fullName: true },
      })
    : await prisma.therapeuticsIntakeSubmission.findFirst({
        where: { email },
        orderBy: { createdAt: "desc" },
        select: { id: true, email: true, phone: true, userId: true, fullName: true },
      });

  if (!intake && input.createIntake !== false) {
    intake = await prisma.therapeuticsIntakeSubmission.create({
      data: {
        userId: user?.id,
        fullName,
        email,
        phone: phone || "—",
        dateOfBirth: "",
        programs: [],
        status: "APPROVED",
        statusNote: partnerSite
          ? `Created from partner pharmacy order (${partnerSite})`
          : fulfillNow
            ? "Created from staff direct pharmacy order"
            : "Created from admin invoice desk",
        payload: {
          source: partnerSite || (fulfillNow ? "staff_direct_order" : "admin_invoice"),
          site: partnerSite || undefined,
          partnerSite: partnerSite || undefined,
          externalRef: externalRef || undefined,
          referralCode: input.referralCode || undefined,
          createdAt: new Date().toISOString(),
          ...(ship
            ? {
                shippingAddress: {
                  line1: ship.line1,
                  line2: ship.line2,
                  city: ship.city,
                  state: ship.state,
                  postal: ship.postal,
                },
              }
            : {}),
        },
      },
      select: { id: true, email: true, phone: true, userId: true, fullName: true },
    });
  } else if (intake) {
    const existingPayload =
      intake &&
      (await prisma.therapeuticsIntakeSubmission.findUnique({
        where: { id: intake.id },
        select: { payload: true },
      }));
    const prev =
      existingPayload?.payload && typeof existingPayload.payload === "object"
        ? (existingPayload.payload as Record<string, unknown>)
        : {};
    intake = await prisma.therapeuticsIntakeSubmission.update({
      where: { id: intake.id },
      data: {
        userId: user?.id || intake.userId || undefined,
        payload: {
          ...prev,
          ...(partnerSite ? { site: partnerSite, partnerSite, source: partnerSite } : {}),
          ...(externalRef ? { externalRef } : {}),
          ...(input.referralCode ? { referralCode: input.referralCode } : {}),
          ...(ship
            ? {
                shippingAddress: {
                  line1: ship.line1,
                  line2: ship.line2,
                  city: ship.city,
                  state: ship.state,
                  postal: ship.postal,
                },
              }
            : {}),
        },
      },
      select: { id: true, email: true, phone: true, userId: true, fullName: true },
    });
  }

  const order = await prisma.order.create({
    data: {
      orderNumber: fulfillNow ? `KP-RX-${Date.now()}` : `KP-INV-${Date.now()}`,
      userId: user?.id ?? intake?.userId ?? undefined,
      intakeSubmissionId: intake?.id ?? undefined,
      email,
      phone: phone || intake?.phone || undefined,
      status: fulfillNow ? "PROCESSING" : "PENDING",
      paymentStatus: fulfillNow ? "PAID" : "UNPAID",
      fulfillmentStatus: fulfillNow ? "PROCESSING" : "UNFULFILLED",
      subtotal,
      shippingTotal,
      total,
      shippingAddress: ship || undefined,
      notes: [
        input.notes?.trim() ||
          (partnerSite
            ? `Partner pharmacy invoice (${partnerSite}) for ${fullName}`
            : fulfillNow
              ? `Staff pharmacy order for ${fullName}`
              : `Invoice for ${fullName}`),
        input.preferredVendor ? `Preferred vendor: ${input.preferredVendor}` : "",
        externalRef ? `Partner ref: ${externalRef}` : "",
      ]
        .filter(Boolean)
        .join("\n"),
      items: {
        create: lineItems.map((item) => ({
          ...item,
          unitPrice: new Prisma.Decimal(item.unitPrice.toFixed(2)),
          lineTotal: new Prisma.Decimal(item.lineTotal.toFixed(2)),
        })),
      },
    },
    include: { items: true },
  });

  if (fulfillNow) {
    const distribution = await forwardPaidOrderToWellnessTech(order.id, { force: true });
    return {
      ...order,
      paymentUrl: null as string | null,
      paymentTokenExpiresAt: null as Date | null,
      emailSent: false,
      distribution,
    };
  }

  const issued = await issueOrderPaymentToken(order.id);
  let emailSent = false;
  if (input.send !== false) {
    const sent = await sendInvoiceEmail({
      to: email,
      fullName,
      orderNumber: order.orderNumber,
      total,
      paymentUrl: issued.paymentUrl,
      notes: input.notes,
    });
    emailSent = emailWasDelivered(sent);
  }

  return {
    ...order,
    paymentUrl: issued.paymentUrl,
    paymentTokenExpiresAt: issued.paymentTokenExpiresAt,
    emailSent,
  };
}

export async function sendInvoiceEmail(input: {
  to: string;
  fullName: string;
  orderNumber: string;
  total: number;
  paymentUrl: string;
  notes?: string | null;
  recurringLabel?: string | null;
  subtotal?: number;
  shippingTotal?: number;
  lineItems?: Array<{ title: string; quantity: number; lineTotal: number }>;
}) {
  const content = buildInvoiceEmail(input);
  return sendTransactionalEmail({
    to: input.to,
    subject: content.subject,
    text: content.text,
    html: content.html,
  });
}

export function invoicePaymentUrlFromToken(token: string | null | undefined) {
  if (!token) return null;
  return orderPaymentUrl(token);
}
