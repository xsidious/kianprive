/**
 * Backfill retail price on PrescribeUSA + Eventide clinical products.
 * retail = cost * (1 + marginPercent/100) + extraDollars   (same as admin "suggested price")
 * UPDATE only. Skips any product that already has a retail price > 0 or has no vendor cost.
 *
 * Usage: node scripts/backfill-clinical-prices.mjs          (dry run)
 *        node scripts/backfill-clinical-prices.mjs --apply  (write)
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

async function main() {
  const setting = await prisma.siteSetting.findUnique({ where: { key: "commerce.pricing" } });
  const raw = setting?.value && typeof setting.value === "object" ? setting.value : {};
  const margin = Number.isFinite(Number(raw.marginPercent)) && Number(raw.marginPercent) >= 0 ? Number(raw.marginPercent) : 40;
  const extra = Number.isFinite(Number(raw.extraDollars)) && Number(raw.extraDollars) >= 0 ? Number(raw.extraDollars) : 0;
  console.log(`mode=${apply ? "APPLY" : "DRY RUN"} margin=${margin}% extra=$${extra}`);

  const products = await prisma.product.findMany({
    where: { source: { in: ["PRESCRIBEUSA", "EVENTIDE"] }, catalogKind: "CLINICAL" },
    select: {
      id: true,
      title: true,
      sku: true,
      source: true,
      price: true,
      wholesalePrice: true,
      vendorOffers: { select: { unitCost: true, shippingCost: true } },
    },
  });

  let updated = 0;
  let alreadyPriced = 0;
  const noCost = [];
  for (const p of products) {
    if (Number(p.price) > 0) {
      alreadyPriced += 1;
      continue;
    }
    const offerCosts = p.vendorOffers
      .map((o) => Number(o.unitCost) + Number(o.shippingCost))
      .filter((c) => c > 0);
    const cost = Number(p.wholesalePrice ?? 0) > 0 ? Number(p.wholesalePrice) : offerCosts.length ? Math.min(...offerCosts) : 0;
    if (!(cost > 0)) {
      noCost.push(p);
      continue;
    }
    const retail = round(round(cost * (1 + margin / 100)) + extra);
    if (apply) {
      await prisma.product.update({
        where: { id: p.id },
        data: { price: retail, ...(Number(p.wholesalePrice ?? 0) > 0 ? {} : { wholesalePrice: round(cost) }) },
      });
    }
    updated += 1;
  }

  console.log(`${apply ? "updated" : "would update"}: ${updated}`);
  console.log(`already priced (untouched): ${alreadyPriced}`);
  console.log(`no vendor cost (left at 0): ${noCost.length}`);
  for (const p of noCost.slice(0, 15)) console.log(`   - [${p.source}] ${p.sku} | ${p.title.slice(0, 70)}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
