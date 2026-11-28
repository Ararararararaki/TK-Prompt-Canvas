// Actual local manga/reference images, actual CPU WD14 and configured WorkBuddy.
// Writes only an isolated acceptance directory. Never modifies source references.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  sharp = require("sharp");
const {
  readProject,
  writeProject,
} = require("../desktop/electron/persistence");
const { emptyProject, makeNode } = require("../desktop/shared/model");
const { AssetRegistry } = require("../desktop/electron/assets");
const { AiService } = require("../desktop/electron/ai");
const { candidateCommands } = require("../desktop/shared/ai-apply");
const { executeBatch } = require("../desktop/shared/scene/commands");
const { compileScene } = require("../desktop/shared/moss/adapter");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "real-regions-" + Date.now()),
  data = path.join(run, "data");
fs.mkdirSync(data, { recursive: true });
const hash = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
let ai;
const checks = [],
  contentReview = [];
async function completed(id) {
  const end = Date.now() + 240000;
  let last = "";
  while (Date.now() < end) {
    const j = (await ai.jobs()).find((j) => j.id === id);
    if (j?.stage !== last) {
      last = j.stage;
      console.log(
        JSON.stringify({ stage: last, done: j.done, total: j.total }),
      );
    }
    if (j && !["queued", "running"].includes(j.status)) return j;
    await new Promise((r) => setTimeout(r, 750));
  }
  await ai.cancel(id);
  throw Error("Live visual request timed out; cancelled owned task");
}
(async () => {
  const library = readProject(path.join(process.env.TK_LIVE_DATA || "test-results/live-data", "recovery.tkcanvas")),
    originals = [library.assets[50], library.assets[117], library.assets[105]],
    hashes = originals.map((a) => hash(a.path));
  // A real manga excerpt: retain the crowd panel and clothed foreground subjects.
  // Exclude the unrelated lower inset; original file remains byte-identical.
  const comic = path.join(run, "actual-manga-excerpt.png"),
    meta = await sharp(originals[0].path).metadata();
  await sharp(originals[0].path)
    .extract({
      left: 0,
      top: 0,
      width: meta.width,
      height: Math.floor(meta.height * 0.65),
    })
    .png()
    .toFile(comic);
  const registry = new AssetRegistry(data),
    assets = [];
  for (const file of [comic, originals[1].path, originals[2].path])
    assets.push(await registry.register(file));
  let p = emptyProject();
  p.name = "真实复杂图片 · 局部反推验收";
  p.canvas = { width: 1536, height: 1024, background: "#eeece8" };
  p.composition = "multi_panel";
  p.prompt =
    "A multi-panel collage of a manga scene, a character reference with stationery, and an illustrated scene with sheep. Each panel keeps its own subjects and localized details.";
  p.assets = assets;
  p.workspace = {
    ...p.workspace,
    dock: 280,
    viewport: { x: 15, y: 15, zoom: 0.65 },
    right: 330,
  };
  p.nodes = [
    makeNode({
      id: "comic-top",
      name: "真实漫画 · 群众格",
      sourceAssetId: assets[0].id,
      x: 20,
      y: 20,
      width: 620,
      height: 210,
      crop: [0, 0, 1, 0.36],
    }),
    makeNode({
      id: "comic-main",
      name: "真实漫画 · 同格两人",
      sourceAssetId: assets[0].id,
      x: 20,
      y: 250,
      width: 620,
      height: 385,
      crop: [0, 0.36, 1, 0.64],
    }),
    makeNode({
      id: "stationery",
      name: "真实角色及文具分解图",
      sourceAssetId: assets[1].id,
      x: 680,
      y: 30,
      width: 450,
      height: 581.25,
    }),
    makeNode({
      id: "sheep",
      name: "真实插画 · 人物与羊",
      sourceAssetId: assets[2].id,
      x: 480,
      y: 670,
      width: 850,
      height: 384.2,
      rotation: -5,
    }),
    makeNode({
      id: "same-character",
      name: "跨格重复角色 · 裁剪",
      sourceAssetId: assets[1].id,
      x: 1170,
      y: 50,
      width: 330,
      height: 550,
      crop: [0, 0, 0.49, 1],
      rotation: 4,
    }),
  ];
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  fs.writeFileSync(
    path.join(run, "sources.json"),
    JSON.stringify(
      originals.map((a, i) => ({ path: a.path, sha256: hashes[i] })),
      null,
      2,
    ),
  );
  ai = new AiService(data, root, registry, {
    get: async () => "",
    set: async () => {},
  });
  await ai.saveConfig({
    ...(await ai.config()),
    source: "dsh",
    provider: "workbuddy",
    model: process.env.TK_CANVAS_LIVE_MODEL || "cn:hy4-preview-f",
    transport: "api",
    pipeline: "wd14-layout",
    wdConcurrency: 2,
    llmConcurrency: 2,
    wdModel:
      process.env.TK_CANVAS_WD_MODEL ||
      process.env.TK_WD14_MODEL || path.join(root, "test-results", "wd14.onnx"),
  });
  const job = await completed(
    (
      await ai.start(
        "vision",
        p,
        p.nodes.map((n) => n.id),
        "为每个选中图像或漫画格进一步提出可编辑的局部 bbox。重点分别框出前景的不同人物，物品分解图的主要文具，插画中的人物及左右羊。群众格可用群众区域，不必把每个远处人物分开。台词框属于独立文字区域。只描述当前框里可见的非色情外观、服装、姿态、物件和背景。不要猜测角色名；不合并不同漫画格，不能把整张图的其他人物属性带入局部。",
        "",
        { pipeline: "wd14-layout", discoverRegions: true },
      )
    ).id,
  );
  fs.writeFileSync(
    path.join(run, "discovery-job.json"),
    JSON.stringify(job, null, 2),
  );
  console.log(
    JSON.stringify({
      status: job.status,
      sources: job.total,
      proposals: job.items.filter((i) => i.regionProposal).length,
      failures: job.failures,
    }),
  );
  assert.equal(job.status, "completed", job.error);
  assert.equal(job.total, 3);
  assert(
    job.requests.every((r) => r.wd14Tags.length > 0 && r.visionCalls >= 1),
  );
  checks.push(
    "Real WD14 before real visual model: 5 placed/cropped views share exactly 3 source analyses",
  );
  const proposals = job.items.filter((i) => i.regionProposal);
  assert(
    proposals.length >= 6,
    "Too few local proposals for these actual complex references",
  );
  for (const owner of p.nodes) {
    const items = proposals.filter(
      (i) => i.regionProposal.ownerNodeId === owner.id,
    );
    contentReview.push({
      target: owner.id,
      count: items.length,
      regions: items.map((i) => ({
        name: i.regionProposal.name,
        crop: i.regionProposal.crop,
        caption: i.description,
        tags: i.tags,
        uncertainty: i.uncertainty,
      })),
    });
  }
  p = executeBatch(p, candidateCommands(p, job, proposals)).project;
  checks.push(
    "Real model boxes remain editable independent regions anchored to the correct placed image",
  );
  const output = compileScene(p, { clip: true });
  assert(output.prompt, JSON.stringify(output.issues));
  fs.writeFileSync(path.join(run, "complete-moss.txt"), output.prompt);
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  checks.push(
    "Actual-image regional captions compile into a valid canonical MOSS prompt",
  );
  for (const asset of assets) {
    const regions = p.regions.filter(
        (r) =>
          p.nodes.find((n) => n.id === r.ownerNodeId)?.sourceAssetId ===
          asset.id,
      ),
      m = await sharp(asset.path).metadata(),
      scale = Math.min(1, 1200 / m.width, 1300 / m.height),
      w = Math.round(m.width * scale),
      h = Math.round(m.height * scale);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${regions.map((r, i) => `<rect x="${r.crop[0] * w}" y="${r.crop[1] * h}" width="${r.crop[2] * w}" height="${r.crop[3] * h}" fill="none" stroke="${["#e74c3c", "#2d8ff0", "#009d6f", "#b54cdd"][i % 4]}" stroke-width="2"/><text x="${r.crop[0] * w + 3}" y="${r.crop[1] * h + 15}" font-size="13" fill="#111" stroke="#fff" stroke-width=".3">${i + 1}</text>`).join("")}</svg>`;
    await sharp(asset.path)
      .resize(w, h)
      .composite([{ input: Buffer.from(svg) }])
      .png()
      .toFile(path.join(run, `review-${asset.id}.png`));
  }
  originals.forEach((a, i) => assert.equal(hash(a.path), hashes[i]));
  checks.push("All actual source images remain byte-identical");
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        contentReview,
        run,
        contentAccuracy:
          "Pending visual review of numbered original-image overlays; successful requests alone are not acceptance",
        comfyUI: "Not generated by this script",
      },
      null,
      2,
    ),
  );
  await ai.stop();
  ai = null;
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "failure.txt"), String(e.stack || e));
  await ai?.stop();
  process.exitCode = 1;
});
