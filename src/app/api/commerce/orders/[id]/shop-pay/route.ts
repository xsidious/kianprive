import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { chargeAuthorizeNetCard, isTherapyPaymentTestMode } from "@/lib/authorize-net";
import { createProductCommissionsForOrder } from "@/lib/commissions";
import { forwardPaidOrderToWellnessTech } from "@/lib/commerce/forward-distribution-order";
import { sendTransactionalEmail } from "@/lib/email";
import { buildPaymentConfirmationEmail } from "@/lib/email-templates";
import { publicAppBaseUrl } from "@/lib/intake/tracking";
import {
  buildDefaultWeightLossIntake,
  createAndPayPatientCheckoutOrder,
  eventidePatientCheckoutEnabled,
  getVitaClinicShopProducts,
  mapOrderItemToVitaItem,
} from "@/lib/eventide/vitaclinic-checkout";

const paySchema = z.object({
  opaqueData: z.object({
    dataDescriptor: z.string().min(1),
    dataValue: z.string().min(1),
  }),
  email: z.string().email().optional(),
  cartId: z.string().optional(),
  dateOfBirth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  gender: z.enum(["male", "female", "nonbinary", "prefer_not_say"]).optional(),
  billTo: z
    .object({
      firstName: z.string().optional(),
      lastName: z.string().optional(),
      address: z.string().optional(),
      city: z.string().optional(),
      state: z.string().optional(),
      zip: z.string().optional(),
    })
    .optional(),
  testCardNumber: z.string().optional(),
});

type Params = { params: Promise<{ id: string }> };

function shipFromOrder(address: unknown) {
  if (!address || typeof address !== "object") return null;
  const ship = address as Record<string, unknown>;
  const line1 = String(ship.line1 || ship.address || ship.street1 || "").trim();
  const city = String(ship.city || "").trim();
  const state = String(ship.state || "").trim();
  const postal = String(ship.postal || ship.zip || ship.zipCode || "").trim();
  if (!line1 || !city || state.length < 2 || postal.length < 3) return null;
  return {
    line1,
    line2: String(ship.line2 || ship.street2 || "").trim() || undefined,
    city,
    state,
    postal,
    country: String(ship.country || "US").trim() || "US",
    firstName: String(ship.firstName || "").trim(),
    lastName: String(ship.lastName || "").trim(),
    name: String(ship.name || ship.fullName || "").trim(),
  };
}

/** Retail shop checkout — Eventide patient_checkout when enabled, else KIAN Authorize.net. */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const parsed = paySchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payment payload." }, { status: 400 });
  }

  const order = await prisma.order.findUnique({
    where: { id },
    include: {
      items: {
        include: {
          product: { select: { id: true, sku: true, externalId: true, title: true, source: true } },
        },
      },
      therapyProposal: { select: { id: true } },
    },
  });

  if (!order) {
    return NextResponse.json({ error: "Order not found." }, { status: 404 });
  }

  if (order.therapyProposal || order.intakeSubmissionId) {
    return NextResponse.json({ error: "Use therapy payment for this order." }, { status: 400 });
  }

  if (order.paymentStatus === "PAID") {
    return NextResponse.json({ error: "Order already paid." }, { status: 400 });
  }

  if (Number(order.total) <= 0 || !order.items.length) {
    return NextResponse.json({ error: "Order is not ready for payment." }, { status: 400 });
  }

  if (
    parsed.data.email &&
    order.email &&
    parsed.data.email.toLowerCase() !== order.email.toLowerCase()
  ) {
    return NextResponse.json({ error: "Email does not match this order." }, { status: 400 });
  }

  const useEventide = eventidePatientCheckoutEnabled();

  try {
    if (useEventide) {
      const ship = shipFromOrder(order.shippingAddress);
      if (!ship) {
        return NextResponse.json(
          { error: "Complete shipping address is required for Eventide checkout." },
          { status: 400 },
        );
      }

      const dateOfBirth = parsed.data.dateOfBirth;
      if (!dateOfBirth) {
        return NextResponse.json(
          { error: "Date of birth is required for pharmacy checkout." },
          { status: 400 },
        );
      }

      const shop = await getVitaClinicShopProducts();
      if (!shop.ok || !shop.products.length) {
        return NextResponse.json(
          { error: shop.ok ? "Eventide patient shop has no listed products." : shop.error },
          { status: 502 },
        );
      }

      const vitaItems: Array<{ sku?: string; product_id?: string; family_key?: string; quantity: number }> = [];
      const unmapped: string[] = [];
      for (const item of order.items) {
        const mapped = mapOrderItemToVitaItem(shop.products, {
          sku: item.sku || item.product.sku,
          externalId: item.product.externalId,
          title: item.title || item.product.title,
          quantity: item.quantity,
        });
        if (!mapped) {
          unmapped.push(item.title || item.sku || item.productId);
          continue;
        }
        vitaItems.push({
          family_key: "family_key" in mapped ? mapped.family_key : undefined,
          sku: "sku" in mapped ? mapped.sku : undefined,
          product_id: "product_id" in mapped ? mapped.product_id : undefined,
          quantity: mapped.quantity,
        });
      }

      if (unmapped.length) {
        return NextResponse.json(
          {
            error: `These cart items are not listed on the Eventide patient shop yet: ${unmapped.join(", ")}. Add/list them in Eventide Patient Shop with retail prices, or disable Eventide checkout for non-pharmacy goods.`,
          },
          { status: 409 },
        );
      }

      const firstName =
        parsed.data.billTo?.firstName?.trim() ||
        ship.firstName ||
        ship.name.split(/\s+/)[0] ||
        "Patient";
      const lastName =
        parsed.data.billTo?.lastName?.trim() ||
        ship.lastName ||
        ship.name.split(/\s+/).slice(1).join(" ") ||
        firstName;
      const email = (order.email ?? parsed.data.email ?? "").trim().toLowerCase();
      if (!email.includes("@")) {
        return NextResponse.json({ error: "Customer email is required." }, { status: 400 });
      }

      const paid = await createAndPayPatientCheckoutOrder({
        externalOrderId: order.orderNumber,
        externalPatientId: email,
        email,
        phone: order.phone || undefined,
        firstName,
        lastName,
        dateOfBirth,
        shippingAddress: {
          line1: ship.line1,
          line2: ship.line2,
          city: ship.city,
          state: ship.state,
          postal: ship.postal,
          country: ship.country,
        },
        items: vitaItems,
        intakeResponses: buildDefaultWeightLossIntake({
          fullName: `${firstName} ${lastName}`.trim(),
          dateOfBirth,
          email,
          phone: order.phone || undefined,
          gender: parsed.data.gender,
        }),
        opaqueData: parsed.data.opaqueData,
        shippingMethod: "ground",
      });

      if (!paid.ok) {
        return NextResponse.json({ error: paid.error }, { status: 402 });
      }

      const charged =
        paid.amountCents != null && paid.amountCents > 0
          ? paid.amountCents / 100
          : Number(order.total);

      await prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: order.id },
          data: {
            paymentStatus: "PAID",
            status: "PAID",
            fulfillmentStatus: "PROCESSING",
            authorizeNetTransId: paid.transactionId || undefined,
            eventideOrderId: paid.eventideOrderId,
            distributionStatus: "eventide_patient_checkout",
            total: charged,
            email,
          },
        });

        await tx.paymentRecord.create({
          data: {
            orderId: order.id,
            provider: paid.dryRun ? "eventide.patient_checkout.test" : "eventide.patient_checkout",
            status: "PAID",
            amount: charged,
            currency: order.currency,
            metadata: {
              eventideOrderId: paid.eventideOrderId,
              eventidePatientId: paid.patientId,
              transactionId: paid.transactionId,
              intakeId: paid.intakeId,
              amountCents: paid.amountCents,
              dryRun: paid.dryRun,
              source: "shop_checkout",
              merchantOfRecord: "eventide",
              splitNote:
                "Eventide MoR: product cost + physician consult (Carmen when own_prescriber) + clinic markup via Routable",
            },
          },
        });

        if (parsed.data.cartId) {
          await tx.cart.updateMany({
            where: { id: parsed.data.cartId, status: "ACTIVE" },
            data: { status: "CONVERTED" },
          });
        }
      });

      // Eventide already has the Rx order — do not wholesale-forward via Practice API.
      await createProductCommissionsForOrder(order.id);

      try {
        const content = buildPaymentConfirmationEmail({
          orderNumber: order.orderNumber,
          total: charged,
          ordersUrl: `${publicAppBaseUrl()}/dashboard/orders`,
        });
        await sendTransactionalEmail({
          to: email,
          subject: content.subject,
          text: content.text,
          html: content.html,
        });
      } catch (err) {
        console.error("[shop-pay] patient email failed:", err);
      }

      const adminTo = process.env.BOOKING_REPORT_EMAIL || process.env.PEPTIDE_INTAKE_REPORT_EMAIL;
      if (adminTo) {
        try {
          await sendTransactionalEmail({
            to: adminTo,
            subject: `Shop order paid (Eventide) — ${order.orderNumber}`,
            text: [
              `Order ${order.orderNumber} paid via Eventide patient_checkout.`,
              `Eventide order: ${paid.eventideOrderId}`,
              `Payment ID: ${paid.transactionId || "—"}`,
              `Amount: $${charged.toFixed(2)}`,
              `Customer: ${email}`,
              "",
              "Split (Eventide): product cost to Eventide/pharmacy, physician consult to Carmen when she reviews, clinic markup to KIAN via Routable.",
            ].join("\n"),
          });
        } catch (err) {
          console.error("[shop-pay] admin email failed:", err);
        }
      }

      return NextResponse.json({
        ok: true,
        rail: "eventide",
        testMode: paid.dryRun,
        orderNumber: order.orderNumber,
        transId: paid.transactionId,
        eventideOrderId: paid.eventideOrderId,
        amountCharged: charged,
      });
    }

    // Legacy: KIAN Authorize.net MoR
    const testMode = isTherapyPaymentTestMode();
    const charge = await chargeAuthorizeNetCard({
      amount: Number(order.total),
      orderNumber: order.orderNumber,
      opaqueData: parsed.data.opaqueData,
      email: order.email ?? parsed.data.email,
      billTo: {
        firstName: parsed.data.billTo?.firstName,
        lastName: parsed.data.billTo?.lastName,
        zip: parsed.data.billTo?.zip,
      },
      testCardNumber: parsed.data.testCardNumber,
    });

    await prisma.$transaction(async (tx) => {
      await tx.order.update({
        where: { id: order.id },
        data: {
          paymentStatus: "PAID",
          status: "PAID",
          fulfillmentStatus: "PROCESSING",
          authorizeNetTransId: charge.transId,
          email: order.email ?? parsed.data.email ?? undefined,
        },
      });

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
            source: "shop_checkout",
            raw: charge.raw,
          },
        },
      });

      if (parsed.data.cartId) {
        await tx.cart.updateMany({
          where: { id: parsed.data.cartId, status: "ACTIVE" },
          data: { status: "CONVERTED" },
        });
      }
    });

    await createProductCommissionsForOrder(order.id);
    await forwardPaidOrderToWellnessTech(order.id);

    const customerEmail = (order.email ?? parsed.data.email ?? "").trim().toLowerCase();
    if (customerEmail.includes("@")) {
      try {
        const content = buildPaymentConfirmationEmail({
          orderNumber: order.orderNumber,
          total: Number(order.total),
          ordersUrl: `${publicAppBaseUrl()}/dashboard/orders`,
        });
        await sendTransactionalEmail({
          to: customerEmail,
          subject: `${testMode ? "[TEST] " : ""}${content.subject}`,
          text: content.text,
          html: content.html,
        });
      } catch (err) {
        console.error("[shop-pay] patient email failed:", err);
      }
    }

    return NextResponse.json({
      ok: true,
      rail: "authorize_net",
      testMode: testMode || charge.testMode,
      orderNumber: order.orderNumber,
      transId: charge.transId,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Payment failed.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
