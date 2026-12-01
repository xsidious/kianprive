import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const rows = await prisma.product.groupBy({
    by: ["source", "catalogKind", "status"],
    _count: { _all: true },
  });
  console.log("== product counts by source/kind/status ==");
  for (const r of rows) console.log(r.source, r.catalogKind, r.status, r._count._all);

  for (const source of ["PRESCRIBEUSA", "EVENTIDE"]) {
    const all = await prisma.product.findMany({
      where: { source },
      select: {
        id: true,
        title: true,
        sku: true,
        price: true,
        wholesalePrice: true,
        status: true,
        vendorOffers: { select: { unitCost: true, shippingCost: true } },
      },
    });
    const retailPositive = all.filter((p) => Number(p.price) > 0).length;
    const wholesalePositive = all.filter((p) => Number(p.wholesalePrice ?? 0) > 0).length;
    const offerPositive = all.filter((p) => p.vendorOffers.some((o) => Number(o.unitCost) > 0)).length;
    console.log(`\n== ${source}: total=${all.length} retail>0=${retailPositive} wholesale>0=${wholesalePositive} offer>0=${offerPositive}`);
    for (const p of all.slice(0, 6)) {
      console.log(
        `  ${p.sku} | ${p.status} | retail=${p.price} | wholesale=${p.wholesalePrice} | offers=${p.vendorOffers.map((o) => o.unitCost).join(",")} | ${p.title.slice(0, 50)}`,
      );
    }
  }

  const setting = await prisma.siteSetting.findUnique({ where: { key: "commerce.pricing" } });
  console.log("\n== commerce.pricing setting ==");
  console.log(JSON.stringify(setting?.value ?? null));
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
