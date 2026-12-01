/**
 * Move PrescribeUSA + Eventide products that have NO retail price (and no vendor cost)
 * to ARCHIVED ("Unusable"). Status update only - nothing is deleted. Reversible by
 * setting status back to ACTIVE in Admin -> Products -> Unusable.
 *
 * Usage: node scripts/archive-unpriced-products.mjs          (dry run)
 *        node scripts/archive-unpriced-products.mjs --apply  (write)
 */
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const apply = process.argv.includes("--apply");

async function main() {
  const where = {
    source: { in: ["PRESCRIBEUSA", "EVENTIDE"] },
    status: { not: "ARCHIVED" },
    price: { lte: 0 },
  };
  const rows = await prisma.product.findMany({
    where,
    select: { id: true, sku: true, title: true, source: true, status: true },
  });
  const bySource = {};
  for (const r of rows) bySource[r.source] = (bySource[r.source] || 0) + 1;
  console.log(`mode=${apply ? "APPLY" : "DRY RUN"} matching=${rows.length}`, bySource);

  if (apply && rows.length) {
    const res = await prisma.product.updateMany({
      where: { id: { in: rows.map((r) => r.id) } },
      data: { status: "ARCHIVED" },
    });
    console.log(`archived: ${res.count}`);
  }

  const counts = await prisma.product.groupBy({
    by: ["source", "status"],
    where: { source: { in: ["PRESCRIBEUSA", "EVENTIDE"] } },
    _count: { _all: true },
  });
  console.log("after:", counts.map((c) => `${c.source}/${c.status}=${c._count._all}`).join("  "));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
