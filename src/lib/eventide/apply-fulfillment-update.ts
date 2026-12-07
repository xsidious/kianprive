import type { FulfillmentStatus, OrderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { buildTrackingUrl } from "@/lib/commerce/tracking-url";
import { notifyPartnerOrderUpdated } from "@/lib/intake/partner-status-sync";
import { sendTransactionalEmail } from "@/lib/email";
import { buildShippingUpdateEmail } from "@/lib/email-templates";
import { publicAppBaseUrl } from "@/lib/intake/tracking";

export type DistributionStatusInput = {
  /** KIAN order number or distributionOrderId or eventideOrderId */
  externalRef: string;
  status?: string | null;
  trackingNumber?: string | null;
  carrier?: string | null;
  trackingUrl?: string | null;
  event?: string | null;
  reason?: string | null;
  eventideOrderId?: string | null;
  distributionStatus?: string | null;
};

const STATUS_MAP: Record<
  string,
  { order?: OrderStatus; fulfillment?: FulfillmentStatus }
> = {
  received: { order: "PROCESSING", fulfillment: "PROCESSING" },
  submitted: { order: "PROCESSING", fulfillment: "PROCESSING" },
  verified: { order: "PROCESSING", fulfillment: "PROCESSING" },
  compounding: { order: "PROCESSING", fulfillment: "PROCESSING" },
  processing: { order: "PROCESSING", fulfillment: "PROCESSING" },
  awaiting_payment: { order: "PROCESSING", fulfillment: "PROCESSING" },
  ready_to_ship: { order: "PROCESSING", fulfillment: "PROCESSING" },
  "ready to ship": { order: "PROCESSING", fulfillment: "PROCESSING" },
  paid: { order: "PROCESSING", fulfillment: "PROCESSING" },
  invoiced: { order: "PROCESSING", fulfillment: "PROCESSING" },
  order_paid: { order: "PROCESSING", fulfillment: "PROCESSING" },
  order_invoiced: { order: "PROCESSING", fulfillment: "PROCESSING" },
  order_fulfilled: { order: "FULFILLED", fulfillment: "FULFILLED" },
  order_shipped: { order: "FULFILLED", fulfillment: "FULFILLED" },
  order_delivered: { order: "DELIVERED", fulfillment: "DELIVERED" },
  order_cancelled: { order: "CANCELED" },
  order_canceled: { order: "CANCELED" },
  order_exception: { order: "PROCESSING", fulfillment: "PROCESSING" },
  fulfilled: { order: "FULFILLED", fulfillment: "FULFILLED" },
  shipped: { order: "FULFILLED", fulfillment: "FULFILLED" },
  delivered: { order: "DELIVERED", fulfillment: "DELIVERED" },
  cancelled: { order: "CANCELED" },
  canceled: { order: "CANCELED" },
  on_hold: { order: "PROCESSING", fulfillment: "PROCESSING" },
  delayed: { order: "PROCESSING", fulfillment: "PROCESSING" },
  exception: { order: "PROCESSING", fulfillment: "PROCESSING" },
};

function normalizeStatus(raw?: string | null) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .replace(/[.\s]+/g, "_");
}

export async function applyDistributionFulfillmentUpdate(input: DistributionStatusInput) {
  const ref = input.externalRef?.trim();
  if (!ref) return { ok: false as const, error: "externalRef is required." };

  const order = await prisma.order.findFirst({
    where: {
      OR: [
        { orderNumber: ref },
        { distributionOrderId: ref },
        { eventideOrderId: ref },
      ],
    },
    include: { fulfillments: { orderBy: { createdAt: "desc" }, take: 1 } },
  });
  if (!order) return { ok: false as const, error: "Order not found." };

  const statusKey = normalizeStatus(input.status || input.distributionStatus || input.event);
  const mapped = STATUS_MAP[statusKey] || {};
  const trackingNumber = input.trackingNumber?.trim() || null;
  const carrier = input.carrier?.trim() || null;
  const trackingUrl =
    input.trackingUrl?.trim() ||
    (trackingNumber ? buildTrackingUrl(trackingNumber, carrier) : null);

  const nextDistributionStatus =
    input.distributionStatus?.trim() ||
    input.status?.trim() ||
    order.distributionStatus ||
    null;

  await prisma.order.update({
    where: { id: order.id },
    data: {
      ...(mapped.order ? { status: mapped.order } : {}),
      ...(mapped.fulfillment ? { fulfillmentStatus: mapped.fulfillment } : {}),
      ...(input.eventideOrderId ? { eventideOrderId: input.eventideOrderId } : {}),
      ...(nextDistributionStatus ? { distributionStatus: nextDistributionStatus } : {}),
      distributionSyncError: input.reason || null,
      lastDistributionWebhookAt: new Date(),
    },
  });

  if (trackingNumber || mapped.fulfillment || input.event) {
    const existing = order.fulfillments[0];
    const shipped =
      statusKey === "shipped" || statusKey === "fulfilled" || input.event?.toUpperCase() === "SHIPPED";
    const delivered = statusKey === "delivered" || input.event?.toUpperCase() === "DELIVERED";

    if (existing) {
      await prisma.fulfillment.update({
        where: { id: existing.id },
        data: {
          status: mapped.fulfillment || existing.status,
          carrier: carrier || existing.carrier || "Carrier",
          trackingNumber: trackingNumber || existing.trackingNumber,
          trackingUrl: trackingUrl || existing.trackingUrl || undefined,
          shippedAt: shipped ? existing.shippedAt || new Date() : existing.shippedAt,
          deliveredAt: delivered ? existing.deliveredAt || new Date() : existing.deliveredAt,
          notes:
            [existing.notes, input.event ? `Event ${input.event}` : "", input.reason || ""]
              .filter(Boolean)
              .join(" · ") || null,
        },
      });
    } else {
      await prisma.fulfillment.create({
        data: {
          orderId: order.id,
          status: mapped.fulfillment || "PROCESSING",
          carrier: carrier || "Carrier",
          trackingNumber,
          trackingUrl,
          shippedAt: shipped ? new Date() : null,
          deliveredAt: delivered ? new Date() : null,
          notes: [input.event ? `Event ${input.event}` : "", input.reason || ""].filter(Boolean).join(" · ") || null,
        },
      });
    }
  }

  if (order.intakeSubmissionId) {
    await notifyPartnerOrderUpdated({
      orderId: order.id,
      status: mapped.order || order.status,
      fulfillment: {
        status: mapped.fulfillment || order.fulfillmentStatus,
        carrier: carrier || order.fulfillments[0]?.carrier || null,
        trackingNumber: trackingNumber || order.fulfillments[0]?.trackingNumber || null,
        trackingUrl: trackingUrl || order.fulfillments[0]?.trackingUrl || null,
      },
    });
  }

  const previousTracking = order.fulfillments[0]?.trackingNumber?.trim() || null;
  const nextTracking = trackingNumber || previousTracking;
  const trackingNewlySet = Boolean(trackingNumber && trackingNumber !== previousTracking);
  if (trackingNewlySet && nextTracking && order.email) {
    try {
      const shipTo = order.shippingAddress as
        | { firstName?: string; lastName?: string; name?: string }
        | null
        | undefined;
      const fullName =
        [shipTo?.firstName, shipTo?.lastName].filter(Boolean).join(" ").trim() ||
        shipTo?.name ||
        null;
      const content = buildShippingUpdateEmail({
        orderNumber: order.orderNumber,
        fullName,
        carrier: carrier || order.fulfillments[0]?.carrier,
        trackingNumber: nextTracking,
        trackingUrl: trackingUrl || order.fulfillments[0]?.trackingUrl,
        ordersUrl: `${publicAppBaseUrl()}/dashboard/orders`,
      });
      await sendTransactionalEmail({
        to: order.email,
        subject: content.subject,
        text: content.text,
        html: content.html,
      });
    } catch (error) {
      console.error("[fulfillment] shipping email failed", order.orderNumber, error);
    }
  }

  return {
    ok: true as const,
    orderId: order.id,
    orderNumber: order.orderNumber,
    status: mapped.order || order.status,
    fulfillmentStatus: mapped.fulfillment || order.fulfillmentStatus,
    trackingNumber,
    trackingUrl,
  };
}
