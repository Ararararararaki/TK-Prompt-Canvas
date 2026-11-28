const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  sharp = require("sharp");
const { emptyProject, makeNode } = require("../desktop/shared/model");
const { execute } = require("../desktop/shared/scene/commands");
const { AssetRegistry } = require("../desktop/electron/assets");
const { writeProject } = require("../desktop/electron/persistence");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "complex-" + Date.now());
fs.mkdirSync(run, { recursive: true });
let app, win;
const checks = [],
  errors = [];
(async () => {
  const data = path.join(run, "data"),
    registry = new AssetRegistry(data),
    assets = [];
  const arts = [
    `<svg width="720" height="480"><rect width="720" height="480" fill="#f5e8ce"/><circle cx="190" cy="235" r="136" fill="#c5483f"/><rect x="410" y="105" width="225" height="285" rx="18" fill="#3872a5"/><text x="35" y="48" font-family="sans-serif" font-size="26" fill="#333">SOURCE A / RED CIRCLE + BLUE RECTANGLE</text></svg>`,
    `<svg width="720" height="480"><rect width="720" height="480" fill="#dde3da"/><path d="M170 80 L330 395 L35 395 Z" fill="#307052"/><circle cx="510" cy="235" r="120" fill="#d3ac40"/><path d="M385 100 L645 365" stroke="#252b31" stroke-width="30"/><text x="35" y="48" font-family="sans-serif" font-size="26" fill="#333">SOURCE B / GREEN TRIANGLE + GOLD CIRCLE</text></svg>`,
  ];
  for (const [i, svg] of arts.entries()) {
    const f = path.join(run, `source-${i ? "B" : "A"}.png`);
    await sharp(Buffer.from(svg)).png().toFile(f);
    assets.push(await registry.register(f));
  }
  let p = emptyProject();
  p.name = "复杂叠图 · 两来源逐一反推";
  p.assets = assets;
  p.canvas = { width: 1200, height: 912, background: "#e9e5dc" };
  p.workspace.viewport = { x: 90, y: 65, zoom: 0.74 };
  p.prompt =
    "几何图形叠图。不同来源分开分析，描述局部可见形状及其来源，不把重叠物体当作一个实体。";
  for (const [i, a] of assets.entries()) {
    const n = makeNode({
      sourceAssetId: a.id,
      name: `来源 ${i ? "B" : "A"}`,
      width: 600,
      height: 400,
      x: 180 + i * 190,
      y: 100 + i * 120,
    });
    p.nodes.push(n);
    p = execute(p, {
      kind: "split",
      id: n.id,
      cutsX: [0.5],
      cutsY: [0.5],
      gap: 5,
    }).project;
  }
  const first = p.nodes.filter((n) => n.sourceAssetId === assets[0].id);
  p = execute(p, { kind: "group", ids: first.map((n) => n.id) }).project;
  const g = p.nodes.find((n) => n.kind === "group");
  p = execute(p, {
    kind: "update",
    updates: [
      { id: g.id, patch: { rotation: 26, opacity: 0.82, x: 265, y: 90 } },
      {
        id: first[0].id,
        patch: {
          description: "人工保留：红色圆形来源，勿覆盖",
          promptLocked: true,
        },
      },
      ...p.nodes
        .filter((n) => n.sourceAssetId === assets[1].id)
        .map((n, i) => ({
          id: n.id,
          patch: {
            rotation: [-17, 12, 31, -8][i],
            x: n.x - (i % 2) * 145,
            y: n.y - (i > 1 ? 80 : 0),
            opacity: 0.72,
          },
        })),
    ],
  }).project;
  p = execute(p, {
    kind: "entity",
    entity: {
      id: "confirmed-red-A",
      name: "来源 A 的红圆",
      description: "用户已确认的红色圆形图案，身份保留",
      color: "#c5483f",
    },
    ids: [first[0].id, first[2].id],
  }).project;
  const file = path.join(run, "complex.tkcanvas");
  writeProject(file, p);
  const hashes = assets.map((a) => a.hash),
    lockId = first[0].id;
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
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, file);
  await win
    .getByRole("button", { name: "打开项目 Ctrl O", exact: true })
    .click();
  await win.waitForFunction(
    () => window.__canvasRead().project.nodes.length === 9,
  );
  await win.getByTestId("canvas").click({ position: { x: 20, y: 20 } });
  await win.keyboard.press("Control+a");
  await win.screenshot({ path: path.join(run, "complex-overlap.png") });
  checks.push(
    "Native canvas renders independent source crops, rotated group, mixed rotations, overlap and transparency",
  );
  await win.getByRole("button", { name: "AI 描述助手", exact: true }).click();
  await win
    .getByRole("combobox", { name: "WD14 模型", exact: true })
    .selectOption({ label: "wd-v1-4-moat-tagger-v2 · 311 MB" });
  await win.getByRole("button", { name: "视觉反推", exact: true }).click();
  await win
    .getByRole("combobox", { name: "LLM 提供商", exact: true })
    .selectOption("workbuddy");
  await win
    .getByRole("combobox", { name: "LLM 模型", exact: true })
    .selectOption("cn:hy4-preview-f");
  await win
    .getByRole("textbox", { name: "视觉反推指导", exact: true })
    .fill(
      "准确描述每个碎片可见的颜色和形状，参考完整来源图及 WD14 候选。局部看不到的部分请注明不确定。不要把 A 与 B 混合，不修改已确认身份。",
    );
  await win.getByRole("button", { name: "开始视觉反推", exact: true }).click();
  await win.waitForFunction(
    () =>
      document
        .querySelector(".ai-job-tabs button")
        ?.textContent?.includes("已完成") ||
      document
        .querySelector(".ai-job-tabs button")
        ?.textContent?.includes("失败"),
    null,
    { timeout: 360000 },
  );
  const jobs = await win.evaluate(() => window.desktop.aiJobs());
  const job = jobs.find((j) => j.kind === "vision");
  assert.equal(job.status, "completed", job.error);
  assert.equal(job.total, 2);
  assert.equal(job.done, 2);
  assert.equal(job.items.length, 8);
  assert.equal(job.requests.length, 2);
  assert(
    job.requests.every((r) => r.visionCalls === 1 && r.wd14Tags.length > 0),
  );
  assert.deepEqual(
    job.requests.map((r) => r.nodeIds.length),
    [4, 4],
  );
  assert.equal(new Set(job.requests.map((r) => r.assetId)).size, 2);
  checks.push(
    "Real WD14 initial tags precede two real stateless vision calls, one per source with its four fragments",
  );
  await win.screenshot({ path: path.join(run, "complex-source-review.png") });
  await win
    .getByRole("button", { name: "选择可应用候选", exact: true })
    .click();
  await win.getByRole("button", { name: "应用 7 条描述", exact: true }).click();
  const after = await win.evaluate(() => window.__canvasRead().project);
  assert.equal(
    after.nodes.find((n) => n.id === lockId).description,
    "人工保留：红色圆形来源，勿覆盖",
  );
  assert.equal(after.entities.length, 1);
  assert.equal(
    after.nodes.filter((n) => n.description && n.id !== lockId).length,
    7,
  );
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  await win.keyboard.press("Control+z");
  const undone = await win.evaluate(() => window.__canvasRead().project);
  assert.deepEqual(
    undone.nodes.map((n) => n.description),
    p.nodes.map((n) => n.description),
  );
  checks.push(
    "Seven reviewed descriptions apply atomically, manual lock and Entity remain, single undo restores",
  );
  assets.forEach((a, i) =>
    assert.equal(
      crypto.createHash("sha256").update(fs.readFileSync(a.path)).digest("hex"),
      hashes[i],
    ),
  );
  assert.deepEqual(errors, []);
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        run,
        requests: job.requests,
        descriptions: job.items.map((i) => ({
          source: i.assetId,
          node: i.nodeId,
          description: i.description,
          uncertainty: i.uncertainty,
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
  process.exitCode = 1;
});
