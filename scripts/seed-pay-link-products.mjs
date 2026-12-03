/**
 * Adds the staff-fulfilled clinical products that were missing from KIAN:
 *   - Comprehensive bloodwork (physician-orderable in the therapy picker), website pricing
 *   - Exosome lines (from Wellness Tech's exosome catalog) so staff can send a KIAN pay link
 *   - Celexo PRO machine (price quoted per practice; staff types it on the invoice)
 *
 * CREATE-ONLY: a product whose SKU already exists is left untouched. Nothing is deleted.
 * These sources (LAB / EXOSOME / EQUIPMENT) are skipped by the pharmacy forwarder.
 *
 * Usage: node scripts/seed-pay-link-products.mjs            (dry run)
 *        node scripts/seed-pay-link-products.mjs --apply    (write)
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

function loadExosomeLines() {
  const file = resolve(process.cwd(), "..", "wellness-tech", "src", "lib", "exosome-catalog.ts");
  const text = readFileSync(file, "utf8");
  const re =
    /\{\s*sku:\s*"([^"]+)",\s*name:\s*"([^"]+)",\s*category:\s*"([^"]+)",\s*size:\s*"([^"]+)",\s*priceCents:\s*(\d+)\s*\}/g;
  const lines = [];
  for (const m of text.matchAll(re)) {
    lines.push({ sku: m[1], name: m[2], category: m[3], size: m[4], priceCents: Number(m[5]) });
  }
  return lines;
}

function slugify(value) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildProducts() {
  const products = [];

  products.push({
    sku: "LAB-COMPREHENSIVE",
    slug: "comprehensive-biomarker-bloodwork",
    title: "Comprehensive Bloodwork (Biomarker Panel)",
    description:
      "Physician-ordered comprehensive biomarker blood panel. Website pricing: $224 guest, $179 member. Cost of goods is not set until the lab vendor cost is confirmed.",
    category: "Bloodwork & Biomarkers",
    subcategory: "Lab panel",
    form: "Lab panel",
    price: 224,
    wholesalePrice: null,
    source: "LAB",
    isPrescription: false,
    productClass: "Lab",
  });

  for (const line of loadExosomeLines()) {
    products.push({
      sku: `EXO-${line.sku}`,
      slug: `exo-${slugify(line.sku)}`,
      title: line.name,
      description: `${line.category} · ${line.size}. Practice price from the Wellness Tech order form. Paid through a KIAN Privé pay link.`,
      category: "Exosome",
      subcategory: line.category,
      form: line.size,
      price: line.priceCents / 100,
      wholesalePrice: null,
      source: "EXOSOME",
      isPrescription: false,
      productClass: "Exosome",
    });
  }

  products.push({
    sku: "EQP-CELEXO-PRO",
    slug: "celexo-pro-platform",
    title: "Celexo PRO 4-in-1 Platform",
    description:
      "Celexo PRO 4-in-1 multi-functional platform with four handpieces. Price is quoted per practice: staff enter the agreed amount on the invoice before sending the pay link.",
    category: "Aesthetic equipment",
    subcategory: "Device",
    form: "4-in-1 platform",
    price: 0,
    wholesalePrice: null,
    source: "EQUIPMENT",
    isPrescription: false,
    productClass: "Equipment",
  });

  return products;
}

async function main() {
  const wanted = buildProducts();
  const skus = wanted.map((p) => p.sku);
  const slugs = wanted.map((p) => p.slug);
  const existing = await prisma.product.findMany({
    where: { OR: [{ sku: { in: skus } }, { slug: { in: slugs } }] },
    select: { sku: true, slug: true },
  });
  const haveSku = new Set(existing.map((e) => e.sku));
  const haveSlug = new Set(existing.map((e) => e.slug));
  const toCreate = wanted.filter((p) => !haveSku.has(p.sku) && !haveSlug.has(p.slug));

  console.log(`mode=${apply ? "APPLY" : "DRY RUN"} wanted=${wanted.length} existing=${existing.length} toCreate=${toCreate.length}`);
  const bySource = {};
  for (const p of toCreate) bySource[p.source] = (bySource[p.source] || 0) + 1;
  console.log("toCreate by source:", bySource);

  if (!apply) {
    for (const p of toCreate.slice(0, 5)) console.log(" ", p.sku, p.title, `$${p.price}`);
    return;
  }

  let created = 0;
  for (const p of toCreate) {
    await prisma.product.create({
      data: {
        slug: p.slug,
        sku: p.sku,
        title: p.title,
        description: p.description,
        category: p.category,
        subcategory: p.subcategory,
        form: p.form,
        price: p.price,
        wholesalePrice: p.wholesalePrice,
        source: p.source,
        isPrescription: p.isPrescription,
        productClass: p.productClass,
        catalogKind: "CLINICAL",
        status: "ACTIVE",
        trackInventory: false,
      },
    });
    created += 1;
  }
  console.log(`created=${created}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
