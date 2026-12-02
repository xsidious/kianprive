/**
 * Convert downloaded PrescribeUSA portal images to compressed WebP under
 * public/vendor/prescribeusa/<portalProductId>.webp and write data/pusa-images.json
 * mapping portal product id (sheetId) -> public path.
 *
 * Inputs (temp, not committed):
 *   $TEMP/pusa-portal.json   portal product export (id, images[])
 *   $TEMP/pusa-img/<id>__<file>   downloaded originals
 */
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const tmp = process.env.TEMP || process.env.TMPDIR || "/tmp";
const portal = JSON.parse(fs.readFileSync(path.join(tmp, "pusa-portal.json"), "utf8"));
const outDir = path.join(root, "public", "vendor", "prescribeusa");
fs.mkdirSync(outDir, { recursive: true });

const prefix = "https://ecomm-prescribe-usa.s3.us-west-2.amazonaws.com/products/";
const map = {};
let ok = 0;
let bytes = 0;

async function main() {
  for (const p of portal) {
    const url = (p.images || []).filter(Boolean)[0];
    if (!url || !url.startsWith(prefix)) continue;
    const src = path.join(tmp, "pusa-img", url.slice(prefix.length).replace(/\//g, "__"));
    if (!fs.existsSync(src)) continue;
    const dest = path.join(outDir, `${p.id}.webp`);
    await sharp(src)
      .rotate()
      .resize({ width: 900, height: 900, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(dest);
    bytes += fs.statSync(dest).size;
    map[p.id] = `/vendor/prescribeusa/${p.id}.webp`;
    ok += 1;
  }
  fs.writeFileSync(path.join(root, "data", "pusa-images.json"), JSON.stringify(map, null, 1));
  console.log(`converted ${ok} images, ${(bytes / 1048576).toFixed(1)} MB total`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
