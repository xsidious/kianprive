import { NextResponse } from "next/server";
import { z } from "zod";
import { createOrderFromCart, recalculateCartTotals } from "@/lib/commerce/service";
import { readPartnerReferralFromRequest } from "@/lib/partner-referral";
import { validateShippingAddress } from "@/lib/commerce/shipping-address";

const checkoutSchema = z.object({
  cartId: z.string().min(1),
  email: z.string().email(),
  phone: z.string().optional(),
  shippingAddress: z.record(z.string(), z.unknown()),
  billingAddress: z.record(z.string(), z.unknown()).optional(),
  partnerCode: z.string().optional(),
});

/** Create unpaid retail order from cart — payment via Authorize.net on checkout page. */
export async function POST(req: Request) {
  const body = await req.json();
  const parsed = checkoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid checkout payload." }, { status: 400 });
  }

  const ship = validateShippingAddress(parsed.data.shippingAddress);
  if (!ship.ok) {
    return NextResponse.json({ error: ship.error }, { status: 400 });
  }

  const billRaw = parsed.data.billingAddress ?? parsed.data.shippingAddress;
  const bill = validateShippingAddress(billRaw);
  const billingAddress = bill.ok
    ? {
        firstName: bill.value.firstName,
        lastName: bill.value.lastName,
        name: bill.value.name,
        line1: bill.value.line1,
        line2: bill.value.line2,
        city: bill.value.city,
        state: bill.value.state,
        postal: bill.value.postal,
        country: bill.value.country ?? "US",
      }
    : ship.value;

  try {
    const { prisma } = await import("@/lib/prisma");
    const cart = await prisma.cart.findUnique({
      where: { id: parsed.data.cartId, status: "ACTIVE" },
    });
    if (!cart) {
      return NextResponse.json({ error: "Cart not found or expired." }, { status: 404 });
    }

    const refreshedCart = await recalculateCartTotals(parsed.data.cartId);
    const partnerCode = parsed.data.partnerCode ?? readPartnerReferralFromRequest(req) ?? undefined;
    const { getShippingConfig, calculateShipping } = await import("@/lib/commerce/shipping");
    const shippingConfig = await getShippingConfig();
    const shippingTotal = calculateShipping(Number(refreshedCart.subtotal), shippingConfig);
    const order = await createOrderFromCart(parsed.data.cartId, {
      email: parsed.data.email,
      phone: parsed.data.phone,
      shippingAddress: ship.value,
      billingAddress,
      shippingTotal,
      partnerCode,
    });

    // Keep cart ACTIVE until Authorize.net payment succeeds (shop-pay converts it).
    return NextResponse.json({
      orderId: order.id,
      orderNumber: order.orderNumber,
      total: Number(order.total),
      taxTotal: Number(order.taxTotal),
      cartId: parsed.data.cartId,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Checkout failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
