import { prisma } from "@/lib/prisma";
import { chargeAuthorizeNetCard, isTherapyPaymentTestMode } from "@/lib/authorize-net";
import { createProductCommissionsForOrder } from "@/lib/commissions";
import { createIntakeMessage } from "@/lib/intake/messages";
import { sendTransactionalEmail } from "@/lib/email";
import { buildPaymentConfirmationEmail, buildSimpleEmail } from "@/lib/email-templates";
import {
  formatVendorSettlementText,
  settleVendorCostsAfterPayment,
} from "@/lib/commerce/vendor-payables";
import { activateTherapySubscriptionFromPayment } from "@/lib/commerce/therapy-subscriptions";
import { forwardPaidOrderToWellnessTech } from "@/lib/commerce/forward-distribution-order";
import { formatChargeDate, intervalLabel } from "@/lib/commerce/therapy-billing";
import { notifyPartnerTherapyPaid } from "@/lib/intake/partner-status-sync";
import { intakeTrackUrl, publicAppBaseUrl } from "@/lib/intake/tracking";
import {
  shippingAddressIsComplete,
  shippingFromBillTo,
} from "@/lib/commerce/shipping-address";

type OpaqueData = { dataDescriptor: string; dataValue: string };

export async function processOrderCardPayment(input: {
  orderId: string;
  opaqueData: OpaqueData;
  billTo?: {
    firstName?: string;
    lastName?: string;
    address?: string;
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
  };
  payerAuthentication?: {
    cavv?: string;
    eciFlag?: string;
  };
  testCardNumber?: string;
  payerUserId?: string | null;
  payerEmail?: string | null;
}) {
  const order = await prisma.order.findUnique({
    where: { id: input.orderId },
    include: {
      intakeSubmission: true,
      partner: { include: { user: { select: { email: true } } } },
      therapyProposal: true,
      therapySubscription: true,
      items: true,
    },
  });
  if (!order) {
    throw new Error("Order not found.");
  }
  if (order.paymentStatus === "PAID") {
    throw new Error("Order already paid.");
  }
  if (Number(order.total) <= 0 || !order.items.length) {
    throw new Error("Order is not ready for payment.");
  }

  const testMode = isTherapyPaymentTestMode();
  if (!testMode && input.testCardNumber) {
    throw new Error("Invalid payment request.");
  }
  const charge = await chargeAuthorizeNetCard({
    amount: Number(order.total),
    orderNumber: order.orderNumber,
    opaqueData: input.opaqueData,
    email: order.email ?? order.intakeSubmission?.email ?? input.payerEmail ?? undefined,
    billTo: input.billTo,
    cardholderAuthentication:
      input.payerAuthentication?.cavv && input.payerAuthentication?.eciFlag
        ? {
            authenticationIndicator: input.payerAuthentication.eciFlag,
            cardholderAuthenticationValue: input.payerAuthentication.cavv,
          }
        : undefined,
    testCardNumber: input.testCardNumber,
  });

  const shipFromCard =
    !shippingAddressIsComplete(order.shippingAddress as Record<string, unknown> | null) && input.billTo
      ? shippingFromBillTo(input.billTo)
      : null;

  const updated = await prisma.$transaction(async (tx) => {
    if (order.therapyProposal) {
      const proposal = await tx.intakeTherapyProposal.findUnique({
        where: { id: order.therapyProposal.id },
        include: {
          items: {
            include: {
              product: { select: { id: true, title: true, sku: true, price: true } },
            },
          },
        },
      });

      if (proposal?.items.length) {
        const lineItems = proposal.items.map((item) => {
          const existing = order.items.find((oi) => oi.productId === item.productId);
          const unit =
            existing ? Number(existing.unitPrice)
            : item.unitPrice != null ? Number(item.unitPrice)
            : Number(item.product.price);
          const qty = item.quantity;
          return {
            productId: item.productId,
            partnerId: order.partnerId,
            title: item.titleSnapshot || item.product.title,
            sku: item.product.sku,
            quantity: qty,
            unitPrice: unit,
            lineTotal: unit * qty,
          };
        });
        const subtotal = lineItems.reduce((s, i) => s + i.lineTotal, 0);
        const shippingTotal = Math.max(0, Number(order.shippingTotal) || 0);
        const taxTotal = Math.max(0, Number(order.taxTotal) || 0);
        const discountTotal = Math.max(0, Number(order.discountTotal) || 0);
        // Keep what was charged (order.total at charge time) and never drop shipping/tax.
        const total = Math.max(
          Number(order.total) || 0,
          subtotal + shippingTotal + taxTotal - discountTotal,
        );
        await tx.orderItem.deleteMany({ where: { orderId: order.id } });
        await tx.order.update({
          where: { id: order.id },
          data: {
            items: { create: lineItems },
            subtotal,
            shippingTotal,
            taxTotal,
            discountTotal,
            total,
            paymentStatus: "PAID",
            status: "PAID",
            fulfillmentStatus: "PROCESSING",
            authorizeNetTransId: charge.transId,
            userId: order.userId ?? order.intakeSubmission?.userId ?? input.payerUserId ?? undefined,
            email: order.email ?? order.intakeSubmission?.email ?? input.payerEmail ?? undefined,
            phone: order.phone ?? order.intakeSubmission?.phone ?? undefined,
            ...(shipFromCard ? { shippingAddress: shipFromCard } : {}),
          },
        });
      } else {
        await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: "PAID",
            status: "PAID",
            fulfillmentStatus: "PROCESSING",
            authorizeNetTransId: charge.transId,
            userId: order.userId ?? order.intakeSubmission?.userId ?? input.payerUserId ?? undefined,
            ...(shipFromCard ? { shippingAddress: shipFromCard } : {}),
          },
        });
      }

      await tx.intakeTherapyProposal.update({
        where: { id: order.therapyProposal.id },
        data: { status: "PAID", paidAt: new Date() },
      });
    } else {
      await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "PAID",
          status: "PAID",
          fulfillmentStatus: "PROCESSING",
          authorizeNetTransId: charge.transId,
          userId: order.userId ?? order.intakeSubmission?.userId ?? input.payerUserId ?? undefined,
          email: order.email ?? input.payerEmail ?? undefined,
          ...(shipFromCard ? { shippingAddress: shipFromCard } : {}),
        },
      });
    }

    await tx.paymentRecord.create({
      data: {
        orderId: order.id,
        provider: testMode || charge.testMode ? "authorize.net.test" : "authorize.net",
        status: "PAID",
        amount: order.total,
        currency: order.currency,
        metadata: {
          authCode: charge.authCode,
          transId: charge.transId,
          testMode: testMode || Boolean(charge.testMode),
          amountCharged: Number(order.total),
          raw: charge.raw,
        },
      },
    });

    return tx.order.findUnique({
      where: { id: order.id },
      include: { items: true, payments: true },
    });
  });

  await createProductCommissionsForOrder(order.id);
  const settlement = await settleVendorCostsAfterPayment(order.id);
  await forwardPaidOrderToWellnessTech(order.id);

  // Partner clinic invoices (and therapy) both stamp intake.payload.site — notify after any paid partner order.
  if (order.intakeSubmissionId) {
    await notifyPartnerTherapyPaid({
      intakeSubmissionId: order.intakeSubmissionId,
      orderNumber: order.orderNumber,
      totalCents: Math.round(Number(order.total) * 100),
    });
  }

  const proposalId = order.therapyProposal?.id ?? order.therapySubscription?.proposalId;
  const activated = proposalId
    ? await activateTherapySubscriptionFromPayment({
        proposalId,
        orderId: order.id,
        transId: charge.transId,
        amount: Number(order.total),
        email: order.email ?? order.intakeSubmission?.email ?? input.payerEmail,
        last4: charge.last4,
      })
    : null;

  if (order.intakeSubmissionId) {
    await createIntakeMessage({
      intakeSubmissionId: order.intakeSubmissionId,
      authorRole: "SYSTEM",
      authorName: "KIAN Privé",
      body: testMode
        ? `Payment recorded for order ${order.orderNumber}. Fulfillment can begin.`
        : `Payment received for order ${order.orderNumber}. Fulfillment can begin.`,
      notifyPatient: false,
    });
  }

  try {
    const { createUserNotification, notifyUserByEmail, notifyClinicalStaff } = await import(
      "@/lib/notifications"
    );
    const payHref = order.id ? `/dashboard/orders/${order.id}` : "/dashboard/orders";
    if (order.userId) {
      await createUserNotification({
        userId: order.userId,
        type: "PAYMENT_RECEIVED",
        title: `Payment received — ${order.orderNumber}`,
        body: "Your order is paid and preparing to ship. Track progress in Orders.",
        href: payHref,
      });
    } else {
      await notifyUserByEmail(order.email || order.intakeSubmission?.email, {
        type: "PAYMENT_RECEIVED",
        title: `Payment received — ${order.orderNumber}`,
        body: "Your order is paid and preparing to ship. Track progress in Orders.",
        href: payHref,
      });
    }
    await notifyClinicalStaff({
      intakeSubmissionId: order.intakeSubmissionId,
      partnerId: order.partnerId,
      type: "PAYMENT_RECEIVED",
      title: `Therapy paid — ${order.orderNumber}`,
      body: "Patient payment received. Fulfill from Orders → Paid — ready to ship.",
      href: "/admin/orders",
    });
  } catch (err) {
    console.error("[process-order-payment] in-app notify failed:", err);
  }

  const providerEmail = order.partner?.user?.email;
  if (providerEmail) {
    await sendTransactionalEmail({
      to: providerEmail,
      subject: `${testMode ? "[TEST] " : ""}Therapy paid — ${order.orderNumber}`,
      text: `Patient completed payment for order ${order.orderNumber}. Fulfillment can proceed.`,
      html: buildSimpleEmail({
        title: "Therapy payment received",
        preheader: `Order ${order.orderNumber} paid`,
        paragraphs: [
          `Patient completed payment for order ${order.orderNumber}.`,
          "Fulfillment can proceed.",
        ],
      }),
    });
  }

  const adminTo = process.env.PEPTIDE_INTAKE_REPORT_EMAIL || process.env.BOOKING_REPORT_EMAIL;
  if (adminTo) {
    const itemLines =
      updated?.items?.map((i) => `- ${i.title} × ${i.quantity} @ $${Number(i.unitPrice).toFixed(2)}`).join("\n") ||
      "(no items)";
    await sendTransactionalEmail({
      to: adminTo,
      subject: `${testMode ? "[TEST] " : ""}Order paid — ${order.orderNumber}`,
      text: [
        `Order ${order.orderNumber} paid.`,
        `Payment ID: ${charge.transId}`,
        `Patient: ${order.intakeSubmission?.fullName ?? "—"} <${order.email ?? order.intakeSubmission?.email ?? ""}>`,
        "",
        "Products (patient prices):",
        itemLines,
        "",
        "Settlement split:",
        formatVendorSettlementText(settlement),
      ].join("\n"),
    });
  }

  if (order.email || order.intakeSubmission?.email) {
    const nextCharge =
      activated && activated.status === "ACTIVE"
        ? formatChargeDate(activated.nextChargeAt)
        : null;
    const refillNote =
      activated && activated.status === "ACTIVE"
        ? `This therapy bills ${intervalLabel(activated.interval, activated.intervalDays)}. Next charge: ${nextCharge ?? "scheduled"}.`
        : null;
    const trackEmail = order.email || order.intakeSubmission?.email || null;
    const trackRef =
      order.intakeSubmission?.publicTrackingToken || order.intakeSubmission?.id || null;
    const trackUrl =
      trackRef != null
        ? intakeTrackUrl({ referenceCode: trackRef, email: trackEmail })
        : `${publicAppBaseUrl()}/track-intake`;
    const content = buildPaymentConfirmationEmail({
      orderNumber: order.orderNumber,
      total: Number(order.total),
      refillNote,
      trackUrl,
      ordersUrl: `${publicAppBaseUrl()}/dashboard/orders`,
    });
    await sendTransactionalEmail({
      to: (order.email || order.intakeSubmission?.email) as string,
      subject: content.subject,
      text: content.text,
      html: content.html,
    });
  }

  return {
    order: updated
      ? {
          id: updated.id,
          orderNumber: updated.orderNumber,
          paymentStatus: updated.paymentStatus,
          status: updated.status,
          fulfillmentStatus: updated.fulfillmentStatus,
        }
      : null,
    transId: charge.transId,
    testMode: testMode || Boolean(charge.testMode),
    amountPaid: Number(order.total),
  };
}
