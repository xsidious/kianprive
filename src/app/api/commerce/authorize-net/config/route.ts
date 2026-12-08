import { NextResponse } from "next/server";
import { authorizeNetPublicConfig } from "@/lib/authorize-net";
import {
  eventidePatientCheckoutEnabled,
  getEventideAcceptJsConfig,
} from "@/lib/eventide/vitaclinic-checkout";

/**
 * Public Accept.js config for shop checkout.
 * When Eventide patient_checkout is on, returns Eventide keys (Eventide MoR).
 * Otherwise returns KIAN Authorize.net keys.
 */
export async function GET() {
  if (eventidePatientCheckoutEnabled()) {
    const eventide = await getEventideAcceptJsConfig();
    if (eventide.ok) {
      return NextResponse.json({
        apiLoginId: eventide.apiLoginId,
        clientKey: eventide.publicClientKey,
        acceptJsUrl: eventide.acceptJsUrl,
        env: "production",
        configured: true,
        testMode: false,
        rail: "eventide",
        testCard: null,
        merchantLabel: "Eventide Wellness Collective",
      });
    }
    return NextResponse.json(
      {
        configured: false,
        rail: "eventide",
        error: eventide.error,
        apiLoginId: "",
        clientKey: "",
        env: "production",
        testMode: false,
        testCard: null,
      },
      { status: 502 },
    );
  }

  return NextResponse.json({
    ...authorizeNetPublicConfig(),
    rail: "authorize_net",
    merchantLabel: "KIAN Privé",
  });
}
