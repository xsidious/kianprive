import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/admin-guard";
import { getAcuityCredentials, isAcuitySchedulingEnabled } from "@/lib/acuity/config";
import { eventideConfigured } from "@/lib/eventide/client";
import { eventidePatientCheckoutEnabled, vitaclinicConfigured } from "@/lib/eventide/vitaclinic-checkout";
import { stripe } from "@/lib/stripe";

function wtConfigured() {
  const base = (process.env.WT_API_URL || process.env.WELLNESS_TECH_API_URL || "").trim();
  const secret = process.env.WT_PARTNER_ORDER_SECRET?.trim() || "";
  return Boolean(base && secret);
}

/** Read-only integration health for admin ops (no secrets). */
export async function GET() {
  const guard = await requireAdminAccess();
  if (!guard.ok) return guard.response;

  const acuityCreds = Boolean(getAcuityCredentials());
  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY && process.env.STRIPE_WEBHOOK_SECRET && stripe);

  let stripeLivemode: boolean | null = null;
  if (stripeConfigured && stripe) {
    try {
      const account = await stripe.accounts.retrieve();
      stripeLivemode = account.livemode;
    } catch {
      stripeLivemode = null;
    }
  }

  return NextResponse.json({
    acuity: {
      configured: acuityCreds,
      schedulingEnabled: acuityCreds && isAcuitySchedulingEnabled(),
      label: acuityCreds
        ? isAcuitySchedulingEnabled()
          ? "Scheduling on"
          : "Credentials present (scheduling off)"
        : "Not configured",
    },
    eventide: {
      configured: eventideConfigured() || vitaclinicConfigured(),
      practiceApi: eventideConfigured(),
      patientCheckout: eventidePatientCheckoutEnabled(),
      label: eventideConfigured()
        ? eventidePatientCheckoutEnabled()
          ? "Practice API + MoR checkout"
          : "Practice API (MoR off)"
        : vitaclinicConfigured()
          ? "Checkout proxy / VitaClinic"
          : "Not configured",
    },
    wellnessTech: {
      configured: wtConfigured(),
      label: wtConfigured() ? "Partner order API ready" : "Not configured",
    },
    stripe: {
      configured: stripeConfigured,
      livemode: stripeLivemode,
      label: stripeConfigured
        ? stripeLivemode === true
          ? "Live mode"
          : stripeLivemode === false
            ? "Test mode"
            : "Configured"
        : "Not configured",
    },
  });
}
