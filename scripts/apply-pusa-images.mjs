/**
 * Set featuredImage on PrescribeUSA products to the mirrored real portal photos.
 * Update only. Matches by externalId `prescribeusa:<sku>` (data/pusa-products.json -> sheetId -> data/pusa-images.json).
 *
 * Usage: node scripts/apply-pusa-images.mjs          (dry run)
 *        node scripts/apply-pusa-images.mjs --apply  (write)
 */
import { readFileSync } from "fs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

const rows = JSON.parse(readFileSync("data/pusa-products.json", "utf8")).products;
const images = JSON.parse(readFileSync("data/pusa-images.json", "utf8"));

async function main() {
  let matched = 0;
  let noImage = 0;
  let notInDb = 0;
  let updated = 0;
  for (const row of rows) {
    const img = images[row.sheetId];
    if (!img) {
      noImage += 1;
      continue;
    }
    const sku = String(row.sku || "").trim();
    const product = await prisma.product.findFirst({
      where: { OR: [{ externalId: `prescribeusa:${sku}` }, { sku }] },
      select: { id: true, featuredImage: true },
    });
    if (!product) {
      notInDb += 1;
      continue;
    }
    matched += 1;
    if (product.featuredImage === img) continue;
    if (apply) {
      await prisma.product.update({ where: { id: product.id }, data: { featuredImage: img } });
    }
    updated += 1;
  }
  console.log(
    `${apply ? "APPLY" : "DRY RUN"}: rows=${rows.length} withPortalImage=${rows.length - noImage} matchedInDb=${matched} ${apply ? "updated" : "wouldUpdate"}=${updated} noPortalImage(kept)=${noImage} notInDb=${notInDb}`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
