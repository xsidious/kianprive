/**
 * VitaClinic patient_checkout (Eventide MoR).
 * Patient pays on kianprive.com via Eventide Accept.js; Eventide takes the charge,
 * pays pharmacy, accrues clinic markup for Routable payout, and charges the
 * physician consult fee when Dr. Carmen (own prescriber) reviews.
 *
 * Do not also charge KIAN Authorize.net or forward the same order on Practice API.
 */

const VITACLINIC_BASE =
  process.env.VITARELAY_VITACLINIC_API_BASE_URL?.replace(/\/$/, "") ||
  "https://vitarelay.com/api/public/v1";

function apiKey() {
  return (
    process.env.VITARELAY_VITACLINIC_API_KEY?.trim() ||
    process.env.VITARELAY_API_KEY?.trim() ||
    process.env.EVENTIDE_API_KEY?.trim() ||
    ""
  );
}

function wtPartnerBase() {
  return (process.env.WT_API_URL || process.env.WELLNESS_TECH_API_URL || "")
    .trim()
    .replace(/\/$/, "");
}

function wtPartnerSecret() {
  return process.env.WT_PARTNER_ORDER_SECRET?.trim() || "";
}

/** Direct Eventide key, or WT partner proxy (production KIAN often has WT secret but not Eventide key). */
export function vitaclinicConfigured() {
  return Boolean(apiKey()) || Boolean(wtPartnerBase() && wtPartnerSecret());
}

function useWtProxy() {
  return !apiKey() && Boolean(wtPartnerBase() && wtPartnerSecret());
}

/** KIAN storefront uses Eventide MoR when enabled (default on). */
export function eventidePatientCheckoutEnabled() {
  // Only EVENTIDE_PATIENT_CHECKOUT_ENABLED controls KIAN shop MoR.
  // Do not inherit WT's PATIENT_CHECKOUT_ENABLED (may be false/unrelated).
  const raw = (process.env.EVENTIDE_PATIENT_CHECKOUT_ENABLED || "true").trim().toLowerCase();
  if (raw === "false" || raw === "0" || raw === "off" || raw === "no") return false;
  return vitaclinicConfigured();
}

type VrError = { error?: { code?: string; message?: string } | string; message?: string };

async function vrFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; error: string; code?: string }> {
  const key = apiKey();
  if (!key) return { ok: false, status: 0, error: "VitaClinic API key is not configured." };

  try {
    const res = await fetch(`${VITACLINIC_BASE}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers || {}),
      },
      cache: "no-store",
    });
    const text = await res.text();
    let body: VrError & T = {} as VrError & T;
    try {
      body = JSON.parse(text) as VrError & T;
    } catch {
      /* non-json */
    }
    if (!res.ok) {
      const code = typeof body.error === "object" ? body.error?.code : undefined;
      const msg =
        typeof body.error === "string"
          ? body.error
          : body.error?.message || body.message || text.slice(0, 240) || `HTTP ${res.status}`;
      return { ok: false, status: res.status, error: msg, code };
    }
    return { ok: true, status: res.status, data: body as T };
  } catch (error) {
    return {
      ok: false,
      status: 0,
      error: error instanceof Error ? error.message : "Network error talking to VitaRelay.",
    };
  }
}

function extractAcceptJsKeys(payload: Record<string, unknown> | null | undefined) {
  const root = payload || {};
  const nested =
    root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : null;
  const checkout =
    (root.checkout && typeof root.checkout === "object"
      ? (root.checkout as Record<string, unknown>)
      : null) ||
    (nested?.checkout && typeof nested.checkout === "object"
      ? (nested.checkout as Record<string, unknown>)
      : null);
  return {
    publicClientKey: String(
      root.public_client_key || nested?.public_client_key || checkout?.public_client_key || "",
    ).trim(),
    apiLoginId: String(root.api_login_id || nested?.api_login_id || checkout?.api_login_id || "").trim(),
    acceptJsUrl: String(
      root.accept_js_url ||
        nested?.accept_js_url ||
        checkout?.accept_js_url ||
        "https://js.authorize.net/v1/Accept.js",
    ).trim(),
  };
}

export async function getEventideAcceptJsConfig() {
  if (!eventidePatientCheckoutEnabled()) {
    return { ok: false as const, error: "Eventide patient checkout is disabled." };
  }

  if (useWtProxy()) {
    const res = await fetch(`${wtPartnerBase()}/api/partner/eventide-checkout/pay`, {
      headers: {
        Authorization: `Bearer ${wtPartnerSecret()}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false as const,
        error: String(data?.error || `WT payment-config failed (${res.status})`),
      };
    }
    return {
      ok: true as const,
      apiLoginId: String(data.apiLoginId || ""),
      publicClientKey: String(data.publicClientKey || ""),
      acceptJsUrl: String(data.acceptJsUrl || "https://js.authorize.net/v1/Accept.js"),
      env: "production" as const,
    };
  }

  const payConfig = await vrFetch<Record<string, unknown>>("/payment-methods/config");
  if (!payConfig.ok) return { ok: false as const, error: payConfig.error };
  const keys = extractAcceptJsKeys(payConfig.data);
  if (!keys.publicClientKey || !keys.apiLoginId) {
    return { ok: false as const, error: "Eventide Accept.js keys missing." };
  }
  return {
    ok: true as const,
    apiLoginId: keys.apiLoginId,
    publicClientKey: keys.publicClientKey,
    acceptJsUrl: keys.acceptJsUrl,
    env: "production" as const,
  };
}

export type VitaShopProduct = {
  id?: string;
  sku?: string;
  name?: string;
  family_key?: string | null;
  platform_product_id?: string | null;
  is_listed?: boolean;
  eligible?: boolean;
  patient_price_cents?: number;
};

export async function getVitaClinicShopProducts() {
  if (useWtProxy()) {
    const res = await fetch(`${wtPartnerBase()}/api/partner/eventide-checkout/shop`, {
      headers: {
        Authorization: `Bearer ${wtPartnerSecret()}`,
        Accept: "application/json",
      },
      cache: "no-store",
    });
    const data = (await res.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
      products?: VitaShopProduct[];
    } | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false as const,
        error: data?.error || `WT shop failed (${res.status})`,
        products: [] as VitaShopProduct[],
      };
    }
    return { ok: true as const, products: data.products || [] };
  }

  const shop = await vrFetch<{
    data?: { products?: VitaShopProduct[] };
    products?: VitaShopProduct[];
  }>("/shop");
  if (!shop.ok) return { ok: false as const, error: shop.error, products: [] as VitaShopProduct[] };
  const products = shop.data.products || shop.data.data?.products || [];
  return { ok: true as const, products };
}

export function mapOrderItemToVitaItem(
  products: VitaShopProduct[],
  input: { sku?: string | null; externalId?: string | null; title?: string | null; quantity: number },
) {
  const sku = (input.sku || "").trim().toLowerCase();
  const external = (input.externalId || "")
    .trim()
    .replace(/^(eventide:|vitarelay:)/i, "")
    .toLowerCase();
  const title = (input.title || "").trim().toLowerCase();

  const match =
    products.find((p) => p.sku && p.sku.toLowerCase() === sku) ||
    products.find((p) => p.id && p.id.toLowerCase() === external) ||
    products.find((p) => p.platform_product_id && p.platform_product_id.toLowerCase() === external) ||
    products.find((p) => p.sku && external && p.sku.toLowerCase() === external) ||
    products.find((p) => p.name && title && p.name.toLowerCase() === title) ||
    products.find(
      (p) => p.name && title && (p.name.toLowerCase().includes(title) || title.includes(p.name.toLowerCase())),
    );

  if (!match) return null;
  if (match.family_key) return { family_key: match.family_key, quantity: input.quantity, matched: match };
  if (match.sku) return { sku: match.sku, quantity: input.quantity, matched: match };
  if (match.id) return { product_id: match.id, quantity: input.quantity, matched: match };
  return null;
}

export type StandardIntakeResponses = Record<string, unknown>;

/** Minimal valid async intake for weight-loss / GLP shop orders. */
export function buildDefaultWeightLossIntake(input: {
  fullName: string;
  dateOfBirth: string;
  email: string;
  phone?: string;
  gender?: "male" | "female" | "nonbinary" | "prefer_not_say";
}) {
  const gender = input.gender || "prefer_not_say";
  const responses: StandardIntakeResponses = {
    treatment_need: ["weight_loss"],
    confirm_name: input.fullName,
    confirm_dob: input.dateOfBirth,
    gender,
    phone: input.phone || "(305) 555-0100",
    email: input.email,
    current_meds: "None listed at checkout",
    has_allergies: "no",
    conditions: ["none"],
    nicotine: "never",
    alcohol: "occasional",
    activity_level: "light",
    height: "5'8\"",
    weight: 180,
    treatment_reason: "Medical weight management / prescribed therapy via KIAN Privé",
    prior_use: "no",
    attest_accurate: true,
    attest_telehealth: true,
  };
  if (gender === "female") {
    responses.pregnant_or_breastfeeding = "no";
    responses.planning_pregnancy_6mo = "no";
  }
  return responses;
}

export async function submitStandardIntake(input: {
  patientId?: string;
  externalPatientId?: string;
  externalIntakeId?: string;
  category?: "async" | "hormone";
  responses: StandardIntakeResponses;
}) {
  const body: Record<string, unknown> = {
    category: input.category || "async",
    responses: input.responses,
  };
  if (input.patientId) body.patient_id = input.patientId;
  if (input.externalPatientId) body.external_patient_id = input.externalPatientId;
  if (input.externalIntakeId) body.external_intake_id = input.externalIntakeId;

  const intake = await vrFetch<{ data?: { id?: string }; id?: string }>("/intakes", {
    method: "POST",
    body: JSON.stringify(body),
  });
  if (!intake.ok) return { ok: false as const, error: intake.error };
  return {
    ok: true as const,
    intakeId: intake.data.data?.id || intake.data.id || null,
  };
}

export async function createAndPayPatientCheckoutOrder(input: {
  externalOrderId: string;
  externalPatientId: string;
  email: string;
  phone?: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string;
  shippingAddress: {
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postal: string;
    country?: string;
  };
  items: Array<{ sku?: string; product_id?: string; family_key?: string; quantity: number }>;
  intakeResponses: StandardIntakeResponses;
  opaqueData: { dataDescriptor: string; dataValue: string };
  shippingMethod?: "ground" | "overnight";
}) {
  if (useWtProxy()) {
    const res = await fetch(`${wtPartnerBase()}/api/partner/eventide-checkout/pay`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${wtPartnerSecret()}`,
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(input),
    });
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok || !data?.ok) {
      return {
        ok: false as const,
        error: String(data?.error || `WT Eventide pay failed (${res.status})`),
        eventideOrderId: typeof data?.eventideOrderId === "string" ? data.eventideOrderId : undefined,
        amountCents: typeof data?.amountCents === "number" ? data.amountCents : null,
      };
    }
    return {
      ok: true as const,
      patientId: typeof data.patientId === "string" ? data.patientId : null,
      eventideOrderId: String(data.eventideOrderId || ""),
      transactionId: typeof data.transactionId === "string" ? data.transactionId : null,
      paymentStatus: typeof data.paymentStatus === "string" ? data.paymentStatus : "paid",
      dryRun: Boolean(data.dryRun),
      amountCents: typeof data.amountCents === "number" ? data.amountCents : null,
      intakeId: null,
    };
  }

  const state = String(input.shippingAddress.state || "")
    .toUpperCase()
    .slice(0, 2);
  const postal = String(input.shippingAddress.postal || "").replace(/\s+/g, "").slice(0, 10);
  const address = {
    line1: input.shippingAddress.line1,
    line2: input.shippingAddress.line2 || undefined,
    city: input.shippingAddress.city,
    state,
    postal_code: postal,
  };
  const country = (input.shippingAddress.country || "US").slice(0, 2).toUpperCase();

  const patient = await vrFetch<{ data?: { id?: string }; id?: string }>("/patients", {
    method: "POST",
    body: JSON.stringify({
      external_patient_id: input.externalPatientId,
      email: input.email,
      phone: input.phone,
      first_name: input.firstName,
      last_name: input.lastName,
      dob: input.dateOfBirth,
      address,
    }),
  });
  if (!patient.ok) return { ok: false as const, error: `Create patient failed: ${patient.error}` };
  const patientId = patient.data.data?.id || patient.data.id;
  if (!patientId) return { ok: false as const, error: "Patient created without id." };

  const intake = await submitStandardIntake({
    patientId,
    externalPatientId: input.externalPatientId,
    externalIntakeId: `${input.externalOrderId}-intake`,
    category: "async",
    responses: input.intakeResponses,
  });
  if (!intake.ok) return { ok: false as const, error: `Create intake failed: ${intake.error}` };

  const order = await vrFetch<{
    data?: {
      id?: string;
      checkout?: Record<string, unknown>;
      status?: string;
      total_cents?: number;
    };
    id?: string;
    checkout?: Record<string, unknown>;
    status?: string;
    total_cents?: number;
  }>("/orders", {
    method: "POST",
    body: JSON.stringify({
      patient_id: patientId,
      external_patient_id: input.externalPatientId,
      external_order_id: input.externalOrderId,
      billing_mode: "patient_checkout",
      shipping_method: input.shippingMethod || "ground",
      shipping_address: {
        name: `${input.firstName} ${input.lastName}`.trim(),
        ...address,
        country,
      },
      items: input.items.map((item) => {
        if (item.family_key) return { family_key: item.family_key, quantity: item.quantity };
        if (item.sku) return { sku: item.sku, quantity: item.quantity };
        return { product_id: item.product_id, quantity: item.quantity };
      }),
    }),
  });
  if (!order.ok) return { ok: false as const, error: `Create Eventide order failed: ${order.error}` };

  const eventideOrderId = order.data.data?.id || order.data.id;
  if (!eventideOrderId) return { ok: false as const, error: "Eventide order missing id." };
  const checkout = order.data.checkout || order.data.data?.checkout || null;
  const amountCents =
    Number(checkout && typeof checkout.amount_cents === "number" ? checkout.amount_cents : NaN) ||
    Number(order.data.total_cents || order.data.data?.total_cents || 0) ||
    null;

  const paid = await vrFetch<{
    paid?: boolean;
    order_id?: string;
    transaction_id?: string | null;
    payment_status?: string;
    dry_run?: boolean;
  }>(`/orders/${eventideOrderId}/pay`, {
    method: "POST",
    body: JSON.stringify({
      opaque_data: {
        dataDescriptor: input.opaqueData.dataDescriptor,
        dataValue: input.opaqueData.dataValue,
      },
    }),
  });
  if (!paid.ok) {
    return {
      ok: false as const,
      error: `Eventide payment failed: ${paid.error}`,
      eventideOrderId,
      amountCents,
    };
  }

  return {
    ok: true as const,
    patientId,
    eventideOrderId: paid.data.order_id || eventideOrderId,
    transactionId: paid.data.transaction_id || null,
    paymentStatus: paid.data.payment_status || "paid",
    dryRun: Boolean(paid.data.dry_run),
    amountCents,
    intakeId: intake.intakeId,
  };
}
