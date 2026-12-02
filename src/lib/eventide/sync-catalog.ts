import { existsSync, readFileSync } from "fs";
import { resolve } from "path";
import { prisma } from "@/lib/prisma";
import { getPricingConfig, suggestedRetailPrice } from "@/lib/commerce/vendor-pricing";
import {
  absoluteAssetUrl,
  fetchAllCatalog,
  fetchPricedCatalogPage,
  eventideConfigured,
  type EventideCatalogProduct,
} from "@/lib/eventide/client";

const PATIENT_MARKUP = 2;

type SyncPricing = Awaited<ReturnType<typeof getPricingConfig>>;

/**
 * Retail price for a clinical item = vendor cost + admin margin (Admin → Pricing).
 * Returns null when the vendor cost is unknown so we never invent a price.
 */
function clinicalRetailFromCost(cost: number | null | undefined, pricing: SyncPricing) {
  if (cost == null || !(cost > 0)) return null;
  return suggestedRetailPrice({ landedCost: cost, pricing, outboundShipping: 0 });
}

function money(centsOrDollars: number, fromCents = false) {
  const n = fromCents ? centsOrDollars / 100 : centsOrDollars;
  return Math.round(n * 100) / 100;
}

function slugify(input: string) {
  return String(input || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 52);
}

/** Replace pharma names with generic GLP labels (do not touch Semax). */
export function applyGlpNaming(text: string | null | undefined) {
  if (!text) return text || "";
  return String(text)
    .replace(/Trizapatide/gi, "GLP 2")
    .replace(/Tirzepatide/gi, "GLP 2")
    .replace(/Semaglutide/gi, "GLP 1")
    .replace(/Retatrutide/gi, "GLP 3")
    .replace(/GLP-2T\s+GLP 2/gi, "GLP-2T")
    .replace(/\s{2,}/g, " ")
    .trim();
}

async function ensureEventideVendor() {
  const email = (
    process.env.EVENTIDE_VENDOR_EMAIL ||
    "fulfillment@thewellnesstech.com"
  ).trim();
  const name = (
    process.env.EVENTIDE_VENDOR_NAME ||
    "Eventide Wellness Collective"
  ).trim();
  const phone = (process.env.EVENTIDE_VENDOR_PHONE || "").trim() || null;
  const contactName =
    process.env.EVENTIDE_VENDOR_CONTACT?.trim() ||
    "Pharmacy Orders";

  const existing = await prisma.vendor.findFirst({
    where: {
      OR: [
        { email: { equals: email, mode: "insensitive" } },
        { name: { equals: name, mode: "insensitive" } },
        { name: { equals: "Eventide Wellness Collective", mode: "insensitive" } },
      ],
    },
  });

  const notes =
    "Live Eventide formulary sync (VitaRelay). Orders flow KIAN → Wellness Tech → Eventide.";

  if (existing) {
    return prisma.vendor.update({
      where: { id: existing.id },
      data: {
        name,
        email: existing.email || email,
        phone: existing.phone || phone,
        contactName: existing.contactName || contactName,
        paymentMethod: existing.paymentMethod || "ACH",
        notes,
      },
    });
  }

  return prisma.vendor.create({
    data: {
      name,
      email,
      phone,
      contactName,
      paymentMethod: "ACH",
      notes,
    },
  });
}

async function priceMapFromVitaRelay() {
  const map = new Map<string, number>();
  let page = 1;
  while (page <= 20) {
    const result = await fetchPricedCatalogPage(100, page);
    if (!result.ok) break;
    const payload = result.data as { data?: EventideCatalogProduct[]; total?: number };
    const rows = Array.isArray(payload.data) ? payload.data : [];
    for (const row of rows) {
      if (row.id && typeof row.price_cents === "number") {
        map.set(row.id, money(row.price_cents, true));
      }
    }
    const total = payload.total ?? rows.length;
    if (!rows.length || map.size >= total) break;
    page += 1;
  }
  return map;
}

function productTitle(row: EventideCatalogProduct) {
  const name = applyGlpNaming(row.name);
  const strength = (row.strengths || []).filter(Boolean).join(" / ");
  const volume = row.volume?.trim();
  return [name, strength || null, volume ? `(${volume})` : null].filter(Boolean).join(" · ");
}

function productDescription(row: EventideCatalogProduct) {
  const bits: string[] = [];
  if (row.description) bits.push(applyGlpNaming(row.description));
  const meta = [
    row.type ? `Type: ${row.type}` : null,
    row.dosage_form ? `Form: ${row.dosage_form}` : null,
    row.strengths?.length ? `Strength: ${row.strengths.join(", ")}` : null,
    row.volume ? `Volume: ${row.volume}` : null,
    row.controlled_substance ? "Controlled substance" : null,
    `VitaRelay id: ${row.id}`,
  ].filter(Boolean);
  bits.push(meta.join(" · "));
  return bits.join("\n\n");
}

export async function syncEventideCatalog(options?: { activateNew?: boolean }) {
  if (!eventideConfigured()) {
    return { ok: false as const, error: "EVENTIDE_API_KEY is not configured on this environment." };
  }

  const catalog = await fetchAllCatalog();
  if (!catalog.ok) return { ok: false as const, error: catalog.error };

  const vendor = await ensureEventideVendor();
  const prices = await priceMapFromVitaRelay();
  const pricing = await getPricingConfig();
  const activateNew = options?.activateNew !== false;

  let created = 0;
  let updated = 0;
  let offers = 0;
  let skipped = 0;

  for (const row of catalog.products) {
    if (!row.id || !row.name) {
      skipped += 1;
      continue;
    }

    const externalId = `eventide:${row.id}`;
    const vendorSku = row.id;
    const title = productTitle(row);
    const slugBase = row.slug || row.id;
    const slug = `eventide-${slugify(slugBase)}`.slice(0, 70);
    const isRx = Boolean(row.requires_prescription) || row.type === "503a" || row.type === "503b";
    const productClass =
      row.type === "503b" ? "503B" : row.type === "rnd" ? "RND" : "503A";
    const catalogKind = row.type === "rnd" && !isRx ? "RETAIL" : "CLINICAL";
    const rawCategory = applyGlpNaming(row.category_label || row.category || "Compounded") || "Compounded";
    const category = rawCategory.startsWith("Eventide") ? rawCategory : `Eventide · ${rawCategory}`;
    const form = row.dosage_form || null;
    const strength = [...(row.strengths || []), row.volume].filter(Boolean).join(" · ") || null;
    const featuredImage = absoluteAssetUrl(row.image_urls?.[0]);
    const wholesale = prices.get(row.id) ?? null;
    const controlledSubstance = Boolean(row.controlled_substance);
    const syncedAt = new Date();
    // Clinical items: cost + admin margin. Retail (rare RUO) uses the shop markup.
    const sellPrice =
      catalogKind === "CLINICAL"
        ? clinicalRetailFromCost(wholesale, pricing)
        : wholesale != null
          ? money(wholesale * PATIENT_MARKUP)
          : null;

    const existing = await prisma.product.findUnique({ where: { externalId } });
    // Never overwrite a clinical price an admin already set by hand.
    const keepManualClinicalPrice =
      catalogKind === "CLINICAL" && existing != null && Number(existing.price) > 0;

    const product = await prisma.product.upsert({
      where: { externalId },
      create: {
        externalId,
        slug,
        title,
        description: productDescription(row),
        category,
        form,
        strength,
        deliveryMethod: form,
        source: "EVENTIDE",
        catalogKind,
        productClass,
        isPrescription: isRx,
        controlledSubstance,
        wholesalePrice: wholesale,
        price: sellPrice ?? 0,
        featuredImage,
        sku: vendorSku.slice(0, 64),
        status: activateNew ? "ACTIVE" : "DRAFT",
        inventoryQty: 100,
        trackInventory: false,
        vendorId: vendor.id,
        lastSyncedAt: syncedAt,
      },
      update: {
        title,
        description: productDescription(row),
        category,
        form,
        strength,
        deliveryMethod: form,
        source: "EVENTIDE",
        catalogKind,
        productClass,
        isPrescription: isRx,
        controlledSubstance,
        lastSyncedAt: syncedAt,
        ...(wholesale != null
          ? {
              wholesalePrice: wholesale,
              ...(catalogKind === "CLINICAL"
                ? keepManualClinicalPrice || sellPrice == null
                  ? {}
                  : { price: sellPrice }
                : { price: sellPrice ?? undefined }),
            }
          : {}),
        ...(featuredImage ? { featuredImage } : {}),
        sku: vendorSku.slice(0, 64),
        vendorId: vendor.id,
        // Keep ACTIVE products active; don't force DRAFT back to ACTIVE if archived intentionally
        ...(existing?.status === "ARCHIVED" ? {} : { status: existing?.status === "DRAFT" && !activateNew ? "DRAFT" : "ACTIVE" }),
      },
    });

    if (existing) updated += 1;
    else created += 1;

    await prisma.productVendorOffer.upsert({
      where: {
        productId_vendorId: { productId: product.id, vendorId: vendor.id },
      },
      create: {
        productId: product.id,
        vendorId: vendor.id,
        unitCost: wholesale ?? 0,
        shippingCost: 0,
        vendorSku,
        notes: `Live sync · type=${row.type || "unknown"}`,
      },
      update: {
        ...(wholesale != null ? { unitCost: wholesale } : {}),
        vendorSku,
        notes: `Live sync · type=${row.type || "unknown"}`,
      },
    });
    offers += 1;
  }

  return {
    ok: true as const,
    totalRemote: catalog.total,
    created,
    updated,
    offers,
    skipped,
    priced: prices.size,
    vendorId: vendor.id,
  };
}

async function ensurePrescribeUsaVendor() {
  const email = (process.env.PRESCRIBEUSA_VENDOR_EMAIL || "orders@prescribeusa.com").trim();
  const name = (process.env.PRESCRIBEUSA_VENDOR_NAME || "PrescribeUSA").trim();
  const existing = await prisma.vendor.findFirst({
    where: {
      OR: [
        { email: { equals: email, mode: "insensitive" } },
        { name: { equals: name, mode: "insensitive" } },
        { name: { equals: "PrescribeUSA", mode: "insensitive" } },
      ],
    },
  });
  if (existing) {
    return prisma.vendor.update({
      where: { id: existing.id },
      data: {
        name,
        email: existing.email || email,
        notes: "PrescribeUSA catalog (Nov 2026 sheet). Separate from Eventide/VitaRelay fulfillment.",
      },
    });
  }
  return prisma.vendor.create({
    data: {
      name,
      email,
      contactName: "PrescribeUSA Orders",
      paymentMethod: "ACH",
      notes: "PrescribeUSA catalog (Nov 2026 sheet). Separate from Eventide/VitaRelay fulfillment.",
    },
  });
}

type PrescribeUsaImportRow = {
  sku: string;
  name: string;
  category: string;
  subcategory?: string;
  form?: string;
  deliveryMethod?: string;
  strength?: string;
  size?: string;
  wholesaleDollars?: number;
  priceCents?: number;
  description?: string;
  sheetId?: string;
};

function pusaImageForForm(form: string) {
  const f = form.toLowerCase();
  if (/pen/.test(f)) {
    return "https://vitarelay.com/__l5e/assets-v1/7a5eff76-3f46-4d87-8a50-de34ef7f27ff/injection-pen.png";
  }
  if (/inj|vial|lyoph|solution/.test(f)) {
    return "https://vitarelay.com/__l5e/assets-v1/0cffe580-da37-48f8-b0d1-5a07027e056b/lyophilized-powder.png";
  }
  return "https://vitarelay.com/__l5e/assets-v1/93425fa8-8402-43ab-ba6b-edf2329a9d39/serum-bottle.png";
}

/** Portal product id (sheetId) -> mirrored real product photo under /public/vendor/prescribeusa. */
function loadPrescribeUsaImageMap(): Record<string, string> {
  try {
    const path = resolve(process.cwd(), "data/pusa-images.json");
    if (!existsSync(path)) return {};
    return JSON.parse(readFileSync(path, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
}

function loadPrescribeUsaRows(): PrescribeUsaImportRow[] {
  const candidates = [
    resolve(process.cwd(), "data/pusa-products.json"),
    resolve(process.cwd(), "../wellness-tech/data/pusa-products.json"),
  ];
  for (const path of candidates) {
    if (!existsSync(path)) continue;
    const raw = JSON.parse(readFileSync(path, "utf8")) as { products?: PrescribeUsaImportRow[] };
    if (Array.isArray(raw.products) && raw.products.length) return raw.products;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { prescribeUsaPensCatalog } = require("@/lib/prescribeusa-pens-catalog") as {
      prescribeUsaPensCatalog: Array<{
        sku: string;
        name: string;
        category: string;
        size: string;
        strength: string;
        priceCents: number;
        description: string;
      }>;
    };
    return prescribeUsaPensCatalog.map((line) => ({
      sku: line.sku,
      name: line.name,
      category: line.category.replace(/^PrescribeUSA(?:\s*Pens)?(?:\s*·\s*)?/i, "") || "Pens",
      form: "Pre-Filled Injectable Pen",
      strength: line.strength,
      size: line.size,
      priceCents: line.priceCents,
      description: line.description,
    }));
  } catch {
    return [];
  }
}

/** Upsert PrescribeUSA catalog from data/pusa-products.json (does not call Eventide). */
export async function syncPrescribeUsaCatalog(options?: { activateNew?: boolean }) {
  const rows = loadPrescribeUsaRows();
  if (!rows.length) {
    return {
      ok: false as const,
      totalRemote: 0,
      created: 0,
      updated: 0,
      offers: 0,
      skipped: 0,
      priced: 0,
      vendorId: "",
      error: "No PrescribeUSA rows found in data/pusa-products.json.",
    };
  }

  const vendor = await ensurePrescribeUsaVendor();
  const pusaImages = loadPrescribeUsaImageMap();
  const pricing = await getPricingConfig();
  const activateNew = options?.activateNew !== false;
  const syncedAt = new Date();
  let created = 0;
  let updated = 0;
  let skipped = 0;
  let priced = 0;

  for (const line of rows) {
    const skuRaw = String(line.sku || "").trim();
    if (!skuRaw || !/^PUSA-/i.test(skuRaw)) {
      skipped += 1;
      continue;
    }
    const externalId = `prescribeusa:${skuRaw}`;
    const sku = skuRaw.slice(0, 64);
    const rawCategory = applyGlpNaming(line.category || "General");
    const category = rawCategory.startsWith("PrescribeUSA")
      ? rawCategory
      : `PrescribeUSA · ${rawCategory}`;
    const slug = `prescribeusa-${slugify(skuRaw)}`.slice(0, 70);
    const form = line.form || line.deliveryMethod || "Compound";
    const strength = [line.strength, line.size].filter(Boolean).join(" · ");
    const priceCents =
      line.priceCents != null && Number.isFinite(Number(line.priceCents))
        ? Math.round(Number(line.priceCents))
        : Math.round(Number(line.wholesaleDollars || 0) * 100);
    if (priceCents > 0) priced += 1;

    const description = [
      line.description || "",
      line.subcategory ? `Subcategory: ${line.subcategory}` : "",
      form ? `Form: ${form}` : "",
      line.strength ? `Strength: ${line.strength}` : "",
      line.size ? `Size: ${line.size}` : "",
      line.sheetId ? `PUSA id: ${line.sheetId}` : "",
      "Source: PrescribeUSA · Nov 2026 sheet",
    ]
      .filter(Boolean)
      .join("\n");

    const existing =
      (await prisma.product.findUnique({ where: { externalId } })) ||
      (await prisma.product.findFirst({ where: { sku } }));

    // Real PrescribeUSA portal photo when we have one; otherwise keep whatever image the
    // product already has, falling back to the generic form image for brand-new rows.
    const featuredImage =
      (line.sheetId ? pusaImages[line.sheetId] : undefined) ||
      existing?.featuredImage ||
      pusaImageForForm(form);
    const data = {
      externalId,
      slug,
      title: applyGlpNaming(line.name || skuRaw),
      description,
      category,
      form,
      strength: strength || null,
      deliveryMethod: form,
      source: "PRESCRIBEUSA",
      catalogKind: "CLINICAL" as const,
      productClass: "503A",
      isPrescription: true,
      controlledSubstance: false,
      wholesalePrice: money(priceCents, true),
      featuredImage,
      sku,
      vendorId: vendor.id,
      lastSyncedAt: syncedAt,
      ...(existing?.status === "ARCHIVED" ? {} : { status: "ACTIVE" as const }),
    };

    const costDollars = money(priceCents, true);
    const retail = clinicalRetailFromCost(costDollars, pricing);
    // Fill retail from cost + margin, but never overwrite a price an admin set by hand.
    const needsRetail = retail != null && (!existing || Number(existing.price) <= 0);

    const product = existing
      ? await prisma.product.update({
          where: { id: existing.id },
          data: needsRetail ? { ...data, price: retail } : data,
        })
      : await prisma.product.create({
          data: {
            ...data,
            price: retail ?? 0,
            status: activateNew ? "ACTIVE" : "DRAFT",
            inventoryQty: 100,
            trackInventory: false,
          },
        });

    if (existing) updated += 1;
    else created += 1;

    await prisma.productVendorOffer.upsert({
      where: {
        productId_vendorId: { productId: product.id, vendorId: vendor.id },
      },
      create: {
        productId: product.id,
        vendorId: vendor.id,
        unitCost: money(priceCents, true),
        shippingCost: 0,
        vendorSku: skuRaw,
        notes: "PrescribeUSA Nov 2026 sheet sync",
      },
      update: {
        unitCost: money(priceCents, true),
        vendorSku: skuRaw,
        notes: "PrescribeUSA Nov 2026 sheet sync",
      },
    });
  }

  return {
    ok: true as const,
    totalRemote: rows.length,
    created,
    updated,
    offers: created + updated,
    skipped,
    priced,
    vendorId: vendor.id,
  };
}
