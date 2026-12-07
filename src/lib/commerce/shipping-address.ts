import { z } from "zod";
import { US_STATES } from "@/lib/commerce/billing-address";

/** Canonical ship-to stored on Order.shippingAddress (pharmacy forwarder reads these keys). */
export type ShippingAddress = {
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postal: string;
  firstName?: string;
  lastName?: string;
  name?: string;
  country?: string;
};

export const shippingAddressSchema = z.object({
  line1: z.string().trim().min(3, "Street address is required."),
  line2: z.string().trim().max(200).optional().nullable(),
  city: z.string().trim().min(2, "City is required."),
  state: z
    .string()
    .trim()
    .transform((s) => s.toUpperCase())
    .refine((s) => (US_STATES as readonly string[]).includes(s), "Select a valid US state."),
  postal: z
    .string()
    .trim()
    .regex(/^\d{5}(-\d{4})?$/, "Enter a valid US ZIP code."),
  firstName: z.string().trim().max(80).optional(),
  lastName: z.string().trim().max(80).optional(),
  name: z.string().trim().max(160).optional(),
  country: z.string().trim().max(2).optional(),
});

type LooseAddress = Record<string, unknown> | null | undefined;

/** Map checkout / billTo / admin aliases into canonical keys before Zod. */
export function coerceShippingInput(raw: LooseAddress): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const line1 = String(raw.line1 ?? raw.address ?? raw.street1 ?? "").trim();
  const line2 = String(raw.line2 ?? raw.street2 ?? "").trim();
  const city = String(raw.city ?? "").trim();
  const state = String(raw.state ?? "").trim().toUpperCase();
  const postal = String(raw.postal ?? raw.zip ?? raw.zipCode ?? "").trim();
  const firstName = String(raw.firstName ?? "").trim();
  const lastName = String(raw.lastName ?? "").trim();
  const name =
    String(raw.name ?? raw.fullName ?? "").trim() ||
    [firstName, lastName].filter(Boolean).join(" ").trim();
  return {
    line1,
    line2: line2 || null,
    city,
    state,
    postal,
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
    ...(name ? { name } : {}),
    country: String(raw.country ?? "US").trim() || "US",
  };
}

export function validateShippingAddress(
  raw: LooseAddress,
): { ok: true; value: ShippingAddress } | { ok: false; error: string } {
  const parsed = shippingAddressSchema.safeParse(coerceShippingInput(raw));
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Shipping address is incomplete." };
  }
  const v = parsed.data;
  if (v.city === "Unknown" || v.postal === "00000") {
    return { ok: false, error: "Shipping address is incomplete (need street, city, state, ZIP)." };
  }
  return {
    ok: true,
    value: {
      line1: v.line1,
      line2: v.line2 || null,
      city: v.city,
      state: v.state,
      postal: v.postal,
      firstName: v.firstName,
      lastName: v.lastName,
      name: v.name,
      country: v.country ?? "US",
    },
  };
}

export function shippingAddressIsComplete(raw: LooseAddress): boolean {
  return validateShippingAddress(raw).ok;
}

export function shippingFromBillTo(billTo: {
  firstName?: string;
  lastName?: string;
  address?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
}): ShippingAddress | null {
  const result = validateShippingAddress({
    firstName: billTo.firstName,
    lastName: billTo.lastName,
    line1: billTo.address,
    city: billTo.city,
    state: billTo.state,
    postal: billTo.zip,
    country: billTo.country ?? "US",
  });
  return result.ok ? result.value : null;
}
