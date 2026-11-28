// Native Electron UI + actual CPU WD14 + isolated OpenAI protocol fixture.
// Fixture captions test application binding, not model visual accuracy.
const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  http = require("node:http"),
  crypto = require("node:crypto"),
  sharp = require("sharp");
const {
  emptyProject,
  makeNode,
  regionSchema,
} = require("../desktop/shared/model");
const { AssetRegistry } = require("../desktop/electron/assets");
const { writeProject } = require("../desktop/electron/persistence");
const { aiConfigSchema } = require("../desktop/shared/ai");
const { compileScene } = require("../desktop/shared/moss/adapter");
const { regionGeometry } = require("../desktop/shared/scene/regions");
const { worldMatrix, point } = require("../desktop/shared/scene/geometry");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "regions-" + Date.now()),
  data = path.join(run, "data");
fs.mkdirSync(data, { recursive: true });
let app, win, server;
const checks = [],
  errors = [],
  requests = [];
const hash = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const read = () => win.evaluate(() => window.__canvasRead());
const check = async (label, fn) => {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
};
const wait = (fn) => win.waitForFunction(fn, null, { timeout: 15000 });
async function start() {
  const env = { ...process.env, TK_CANVAS_DATA: data };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.TK_CANVAS_TEST_EXE;
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errors.push(String(e)));
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1550, height: 1000 }),
  );
  await wait(() => window.__canvasRead?.().ready);
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    },
    path.join(run, "saved.tkcanvas"),
  );
}
async function close() {
  const done = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await done;
  app = null;
}
async function xy(id, x, y) {
  const s = await read(),
    n = s.project.nodes.find((n) => n.id === id),
    b = await win.getByTestId("canvas").boundingBox(),
    v = s.project.workspace.viewport,
    q = point(worldMatrix(s.project, n), { x: n.width * x, y: n.height * y });
  return { x: b.x + v.x + q.x * v.zoom, y: b.y + v.y + q.y * v.zoom };
}
async function drag(a, b) {
  await win.mouse.move(a.x, a.y);
  await win.mouse.down();
  await win.mouse.move(b.x, b.y, { steps: 14 });
  await win.mouse.up();
}
async function layer(id) {
  await win
    .locator(`[data-node-id="${id}"]`)
    .click({ position: { x: 7, y: 16 } });
}
async function draw(id, a, b) {
  await layer(id);
  await win
    .locator(".inspector")
    .getByRole("button", { name: "手工划出局部区域", exact: true })
    .click();
  await drag(await xy(id, ...a), await xy(id, ...b));
  await wait(() => !document.querySelector('[data-testid="region-drawing"]'));
  return (await read()).selection[0];
}
async function commit(label, value) {
  const f = win.getByLabel(label, { exact: true });
  await f.fill(value);
  await f.press("Tab");
}
async function waitJob(previous = "") {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    const j = await win.evaluate(
      async () => (await window.desktop.aiJobs())[0],
    );
    if (j && j.id !== previous && !["queued", "running"].includes(j.status))
      return j;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw Error("AI job timeout");
}
(async () => {
  const image = path.join(run, "actual-manga.png");
  fs.copyFileSync(
    path.join(
      root,
      "test-results/real-regions-1793727850999/actual-manga-excerpt.png",
    ),
    image,
    fs.constants.COPYFILE_EXCL,
  );
  const beforeHash = hash(image),
    registry = new AssetRegistry(data),
    asset = await registry.register(image),
    p = emptyProject();
  p.name = "局部区域桌面验收";
  p.workspace.dock = 280;
  p.workspace.viewport = { x: 30, y: 25, zoom: 0.8 };
  p.prompt = "A collage of separately framed subjects and a title.";
  p.assets = [asset];
  p.nodes = [
    makeNode({
      id: "image-a",
      name: "同图两人",
      sourceAssetId: asset.id,
      x: 40,
      y: 65,
      width: 530,
      height: 397.5,
      description: "Two subjects stand apart.",
    }),
    makeNode({
      id: "image-b",
      name: "旋转裁剪的同源图",
      sourceAssetId: asset.id,
      x: 710,
      y: 90,
      width: 380,
      height: 350,
      crop: [0.2, 0.1, 0.7, 0.8],
      rotation: 11,
      description: "A cropped view of the same scene.",
    }),
  ];
  p.regions = [
    regionSchema.parse({
      id: "rotated-person",
      ownerNodeId: "image-b",
      name: "旋转图中的人",
      crop: [0.62, 0.18, 0.25, 0.7],
      description: "A brown-haired person in a brown coat.",
      tags: ["brown_hair", "coat"],
    }),
  ];
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models") {
      res.end(JSON.stringify({ data: [{ id: "fixture-vision" }] }));
      return;
    }
    const input = JSON.parse(raw),
      context = JSON.parse(input.messages[1].content[0].text);
    requests.push(context);
    const items = context.nodes.map((n) => ({
      nodeId: n.id,
      description: n.replacement
        ? "Hoshino from Blue Archive, with pink hair and blue eyes, stands in the original blue skirt."
        : "A person wearing a blue skirt stands in the selected region.",
      tags: n.replacement
        ? ["pink_hair", "blue_eyes", "blue_skirt"]
        : ["blue_skirt"],
      label: "character",
      ...(context.regionDiscovery.enabled
        ? {
            regions: [
              {
                name: "Left person",
                bbox: [0.1, 0.16, 0.38, 0.9],
                label: "character",
                description: "A pink-haired person in a blue skirt.",
                tags: ["pink_hair", "blue_skirt"],
              },
              {
                name: "Right person",
                bbox: [0.63, 0.16, 0.9, 0.9],
                label: "character",
                description: "A brown-haired person wearing a brown coat.",
                tags: ["brown_hair", "brown_coat"],
              },
            ],
          }
        : {}),
    }));
    res.end(
      JSON.stringify({
        choices: [
          {
            finish_reason: "stop",
            message: { content: JSON.stringify({ items }) },
          },
        ],
      }),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "ai/settings.json"),
    JSON.stringify(
      aiConfigSchema.parse({
        source: "manual",
        url: `http://127.0.0.1:${server.address().port}/v1`,
        model: "fixture-vision",
        wdModel:
          process.env.TK_CANVAS_WD_MODEL ||
          "E:/1AI/ComfyUI-aki-v3/ComfyUI/custom_nodes/ComfyUI-WD14-Tagger/models/wd-v1-4-moat-tagger-v2.onnx",
        pipeline: "wd14-layout",
        wdConcurrency: 2,
        llmConcurrency: 2,
      }),
    ),
  );
  await start();
  let left;
  await check(
    "Manual drawing creates a source-relative semantic region without splitting the original image",
    async () => {
      left = await draw("image-a", [0.1, 0.15], [0.4, 0.88]);
      const s = await read(),
        r = s.project.regions.find((r) => r.id === left);
      assert(r);
      assert.equal(s.project.nodes.length, 2);
      assert(Math.abs(r.crop[0] - 0.1) < 0.004);
      assert(Math.abs(r.crop[2] - 0.3) < 0.004);
    },
  );
  await check(
    "Bottom final prompt and retained tags commit through undo/redo",
    async () => {
      await commit("LLM 最终反推", "A pink-haired person in a blue skirt.");
      await commit("最终保留标签", "pink_hair, blue_skirt");
      let s = await read();
      assert.deepEqual(s.project.regions.find((r) => r.id === left).tags, [
        "pink_hair",
        "blue_skirt",
      ]);
      await win.locator(".inspector .panel-heading").click();
      await win.keyboard.press("Control+z");
      assert.deepEqual(
        (await read()).project.regions.find((r) => r.id === left).tags,
        [],
      );
      await win.keyboard.press("Control+y");
    },
  );
  await check(
    "Region drag changes only local geometry and preserves source/hash",
    async () => {
      await win.locator(`[data-region-id="${left}"]`).click();
      const s = await read(),
        r = s.project.regions.find((r) => r.id === left),
        a = await xy("image-a", r.crop[0] + 0.12, r.crop[1] + 0.3);
      await drag(a, { x: a.x + 20, y: a.y + 12 });
      const next = (await read()).project.regions.find((r) => r.id === left);
      assert(Math.abs(next.crop[0] - r.crop[0]) > 0.01);
      assert.equal(hash(image), beforeHash);
    },
  );
  await check(
    "Copying one region carries only its image and selected region, paste is independently undoable",
    async () => {
      await win.keyboard.press("Control+c");
      await win.keyboard.press("Control+v");
      await wait(() => window.__canvasRead().project.nodes.length === 3);
      const s = await read();
      assert.equal(s.project.regions.length, 3);
      assert.equal(
        s.project.regions.filter((r) => r.ownerNodeId === s.project.nodes[2].id)
          .length,
        1,
      );
      await win.keyboard.press("Control+z");
      assert.equal((await read()).project.nodes.length, 2);
    },
  );
  await check(
    "Click-open anchored editor commits locally; Escape discards an unfinished prompt",
    async () => {
      await win.locator(`[data-region-id="${left}"]`).click();
      await win
        .getByRole("button", { name: "指导此区域", exact: true })
        .click();
      const dialog = win.getByRole("dialog", { name: "区域提示词与指导" });
      await dialog.waitFor();
      const field = dialog.getByLabel("浮窗区域提示词");
      await field.fill("Discard this unfinished text");
      await field.press("Escape");
      assert.notEqual(
        (await read()).project.regions.find((r) => r.id === left).description,
        "Discard this unfinished text",
      );
      await dialog.getByRole("button", { name: "关闭区域指导" }).click();
    },
  );
  await check(
    "Actual CPU WD14 tags only the selected crop without a visual HTTP call",
    async () => {
      await win.getByLabel("右栏反推预设").selectOption("wd14-tags");
      await win
        .locator(".inspector")
        .getByRole("button", { name: "开始反推", exact: true })
        .click();
      const job = await waitJob();
      assert.equal(job.kind, "wd14");
      assert.equal(job.status, "completed", job.error);
      assert.equal(requests.length, 0);
      assert.equal(job.items.length, 1);
      assert.equal(job.items[0].nodeId, left);
      assert(job.items[0].provider.includes("CPU"));
    },
  );
  await check(
    "LLM fine division directly adds editable boxes without approval",
    async () => {
      await layer("image-a");
      const previous = await win.evaluate(
        async () => (await window.desktop.aiJobs())[0]?.id ?? "",
      );
      await win
        .locator(".inspector")
        .getByRole("button", { name: "LLM 细分", exact: true })
        .click();
      const job = await waitJob(previous);
      assert.equal(job.status, "completed", job.error);
      assert.equal(job.items.filter((i) => i.regionProposal).length, 2);
      await wait(() => window.__canvasRead().project.regions.length === 4);
      assert.equal((await read()).project.regions.length, 4);
      const firstProposal = job.items.find((i) => i.regionProposal);
      await win
        .locator(`[data-region-id="${firstProposal.regionProposal.id}"]`)
        .click();
      await commit("左 X %", "13");
      assert(
        Math.abs(
          (await read()).project.regions.find((r) => r.name === "Left person")
            .crop[0] - 0.13,
        ) < 0.0001,
      );
      assert.equal(requests[0].nodes.length, 1);
      assert(requests[0].wd14Candidates.tags.length > 0);
    },
  );
  await check(
    "Linear/map prompt views track selection and Copy exports the canonical full MOSS prompt",
    async () => {
      await win
        .getByRole("button", { name: "完整提示词", exact: true })
        .click();
      const view = win.getByTestId("canvas-prompt-view");
      await view.locator(".complete-segments button").first().click();
      const id = (await read()).selection[0];
      assert(id);
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      await win.getByLabel("画布结果缩略图").waitFor();
      await commit(
        "LLM 最终反推",
        "A locally edited person in the original outfit.",
      );
      assert.equal(
        (await read()).project.regions.find((r) => r.id === id).description,
        "A locally edited person in the original outfit.",
      );
      await win
        .getByRole("button", { name: "复制完整 MOSS", exact: true })
        .click();
      const text = await app.evaluate(async ({ clipboard }) =>
        clipboard.readText(),
      );
      assert.equal(
        text,
        compileScene((await read()).project, { clip: true }).prompt,
      );
      assert(text.includes('"bbox"'));
      await win.screenshot({ path: path.join(run, "region-workspace.png") });
    },
  );
  await check(
    "Save/reopen preserves all regions, tags and transformed bbox",
    async () => {
      await win.keyboard.press("Control+s");
      await win.waitForTimeout(400);
      const p = (await read()).project;
      await close();
      await start();
      const reopened = (await read()).project;
      assert.deepEqual(reopened.regions, p.regions);
      for (const r of p.regions)
        assert.deepEqual(
          regionGeometry(reopened, r).box,
          regionGeometry(p, r).box,
        );
      assert.equal(hash(image), beforeHash);
    },
  );
  assert.deepEqual(errors, []);
  await close();
  server.close();
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        run,
        visualModel: "controlled protocol fixture; CPU WD14 real",
        requests: requests.map((c) => ({
          nodes: c.nodes.map((n) => n.id),
          discovery: c.regionDiscovery.enabled,
        })),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "failure.txt"), String(e.stack || e));
  if (win)
    await win
      .screenshot({ path: path.join(run, "failure.png") })
      .catch(() => {});
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  server?.close();
  process.exitCode = 1;
});
