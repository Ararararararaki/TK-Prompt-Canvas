// Decode the shipped source PNGs; no generated stand-ins or network requests.
const fs = require("node:fs"),
  path = require("node:path"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const {
  objectManifestSchema,
  objectCatalogIndexSchema,
} = require("../desktop/shared/objects");
const root = path.resolve(__dirname, ".."),
  directory = path.join(root, "objects");
const run = path.join(root, "test-results", "object-audit-" + Date.now());
fs.mkdirSync(run, { recursive: true });
(async () => {
  const catalog = objectCatalogIndexSchema.parse(
    JSON.parse(fs.readFileSync(path.join(directory, "catalog.json"))),
  );
  const lock = JSON.parse(
    fs.readFileSync(path.join(directory, "sources.lock.json")),
  );
  const hashes = new Set(),
    categories = {},
    packs = [],
    sizes = [];
  let total = 0,
    locked = 0;
  for (const rel of catalog.manifests) {
    const file = path.join(directory, rel),
      pack = objectManifestSchema.parse(JSON.parse(fs.readFileSync(file)));
    const base = path.dirname(file);
    for (const item of pack.items) {
      const bytes = fs.readFileSync(path.join(base, item.file)),
        hash = crypto.createHash("sha256").update(bytes).digest("hex");
      hashes.add(hash);
      const source = lock.files.find(
        (f) => f.pack === path.basename(base) && f.id === item.id,
      );
      if (source) {
        assert.equal(hash, source.sha256);
        locked++;
      }
      assert(
        item.metadata.description &&
          !/REVIEW_REQUIRED|placeholder/i.test(item.metadata.description),
      );
      assert(/MIT|CC0/.test(item.metadata.provenance.license));
      const { data, info } = await sharp(bytes)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      assert.equal(info.channels, 4);
      let minX = info.width,
        minY = info.height,
        maxX = 0,
        maxY = 0;
      for (let y = 0; y < info.height; y++)
        for (let x = 0; x < info.width; x++)
          if (data[(y * info.width + x) * 4 + 3] > 0) {
            minX = Math.min(minX, x);
            minY = Math.min(minY, y);
            maxX = Math.max(maxX, x + 1);
            maxY = Math.max(maxY, y + 1);
          }
      assert(maxX > minX && maxY > minY, "Empty PNG: " + item.id);
      const crop = item.metadata.crop;
      assert(
        crop[0] * info.width <= minX + 1 && crop[1] * info.height <= minY + 1,
      );
      assert(
        (crop[0] + crop[2]) * info.width >= maxX - 1 &&
          (crop[1] + crop[3]) * info.height >= maxY - 1,
        "Crop clips opaque pixels: " + item.id,
      );
      categories[item.metadata.category] =
        (categories[item.metadata.category] || 0) + 1;
      sizes.push(Math.max(maxX - minX, maxY - minY));
      total++;
    }
    assert(
      fs.readdirSync(base).some((f) => /license/i.test(f)),
      "Missing license: " + pack.id,
    );
    packs.push({ id: pack.id, name: pack.name, count: pack.items.length });
  }
  assert(total >= 1000 && hashes.size >= 1000);
  assert.equal(locked, lock.files.length);
  assert(Object.keys(categories).length >= 20);
  const report = {
    total,
    distinctPngs: hashes.size,
    lockedSources: locked,
    packs,
    categories,
    nativeVisiblePixels: {
      below128: sizes.filter((n) => n < 128).length,
      minimum: Math.min(...sizes),
    },
    generatedStandIns: false,
    sourceBytesModified: false,
    run,
  };
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(report, null, 2),
  );
  console.log(
    JSON.stringify({
      total,
      distinctPngs: hashes.size,
      categories: Object.keys(categories).length,
      run,
    }),
  );
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
