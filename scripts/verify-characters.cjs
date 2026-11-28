const screenshot = require("./test-capture.cjs");
// Hidden-window acceptance: real character endpoints, real complex art and the chosen live LLM.
const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const {
    readProject,
    writeProject,
  } = require("../desktop/electron/persistence"),
  { AssetRegistry } = require("../desktop/electron/assets"),
  { aiConfigSchema } = require("../desktop/shared/ai"),
  { compileScene } = require("../desktop/shared/moss/adapter"),
  { standaloneCaption } = require("../desktop/shared/prompt-output");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "characters-real-" + Date.now()),
  data = path.join(run, "data"),
  source = path.join(
    root,
    "test-results/real-workspace-packaged-1793728858084/reviewed-complex.tkcanvas",
  ),
  index = "E:/claude program/ComfyUI-Anima-Batch-LoRA/anima_animadex.json.gz";
fs.mkdirSync(data, { recursive: true });
let app, win;
const checks = [],
  errors = [],
  hash = (f) =>
    crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
  read = () => win.evaluate(() => window.__canvasRead().project);
async function hidden() {
  assert(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every(
        (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
      ),
    ),
  );
}
async function start() {
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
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
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1800, height: 1120 }),
  );
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await hidden();
  await app.evaluate(
    ({ dialog }, f) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    },
    path.join(run, "characters.tkcanvas"),
  );
}
async function close() {
  const end = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await end;
  app = null;
}
async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}
async function layer(id) {
  await win
    .locator(`[data-node-id="${id}"], [data-region-id="${id}"]`)
    .first()
    .click({ position: { x: 7, y: 12 } });
}
async function latestJob(afterId = "") {
  let last = "";
  const end = Date.now() + 300000;
  while (Date.now() < end) {
    const j = await win.evaluate(
      async () => (await window.desktop.aiJobs())[0],
    );
    if (j && j.id !== afterId) {
      if (last !== j.stage) {
        last = j.stage;
        console.log("STAGE " + last);
      }
      if (!["queued", "running"].includes(j.status)) return j;
    }
    await new Promise((r) => setTimeout(r, 700));
  }
  throw Error("Live model timed out");
}
async function finalText() {
  return win.getByLabel("LLM 最终反推", { exact: true }).inputValue();
}
async function full() {
  await win.getByRole("button", { name: "完整提示词", exact: true }).click();
  const c = compileScene(await read(), { clip: true });
  assert(c.prompt, JSON.stringify(c.issues));
  assert.equal(
    await win.getByLabel("完整 MOSS 提示词", { exact: true }).inputValue(),
    c.prompt,
  );
  await win.getByRole("button", { name: "复制完整 MOSS", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    c.prompt,
  );
  return c;
}
(async () => {
  const p = readProject(source),
    sourceHash = hash(source),
    indexHash = hash(index),
    registry = new AssetRegistry(data),
    girl = p.regions.find(
      (r) => r.ownerNodeId === "comic-main" && r.name === "girl",
    );
  for (const a of p.assets) await registry.register(a.path, a);
  p.workspace = {
    ...p.workspace,
    left: 230,
    right: 340,
    layers: 220,
    dock: 315,
    aiConsumed: [],
    viewport: { x: 25, y: 20, zoom: 0.43 },
  };
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "ai/settings.json"),
    JSON.stringify(
      aiConfigSchema.parse({
        source: "dsh",
        transport: "bridge",
        provider: "opencode-go",
        model: "deepseek-v4.1-flash",
        preset: "moss-regions",
        pipeline: "wd14-layout",
        wdModel:
          "E:/1AI/ComfyUI-aki-v3/ComfyUI/custom_nodes/ComfyUI-WD14-Tagger/models/wd-v1-4-moat-tagger-v2.onnx",
      }),
    ),
  );
  fs.mkdirSync(path.join(data, "characters"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "characters/settings.json"),
    JSON.stringify({ version: 1, file: index }),
  );
  await start();
  let placedId, baseline, creativeJob, replacementJob, edited;
  await check(
    "36k local character index, work filtering and virtualized real portraits do not import the whole library",
    async () => {
      await win.getByRole("button", { name: "人物", exact: true }).click();
      await win.waitForFunction(() =>
        document
          .querySelector('.character-filter-row [role="status"]')
          ?.textContent.match(/\d{5}/),
      );
      assert((await win.locator(".character-card").count()) < 20);
      assert.equal((await read()).assets.length, p.assets.length);
      await win.getByLabel("人物作品分类").selectOption({
        label: (
          await win
            .getByLabel("人物作品分类")
            .locator("option")
            .allTextContents()
        ).find((s) => s.startsWith("Blue Archive ·")),
      });
      await win.waitForFunction(() =>
        [...document.querySelectorAll(".character-card>small")].every(
          (e) => e.textContent === "Blue Archive",
        ),
      );
      await win.getByLabel("人物作品分类").selectOption("");
      await win.getByLabel("搜索资源").fill("星野");
      await win
        .getByRole("button", {
          name: "人物 Hoshino (Blue Archive)",
          exact: true,
        })
        .waitFor();
      await win.waitForFunction(() =>
        [...document.querySelectorAll(".character-card img")].some(
          (i) =>
            i.alt === "Hoshino (Blue Archive)" &&
            i.complete &&
            i.naturalWidth > 0,
        ),
      );
    },
  );
  await check(
    "Wheel scrolling the 36k character list keeps the whole UI mounted",
    async () => {
      const panel = win.getByLabel("人物作品分类");
      await panel.selectOption("");
      // 上一项检查留下了「星野」搜索词，先清空才能回到 36k 全量列表。
      await win.getByLabel("搜索资源").fill("");
      await win.waitForFunction(
        () =>
          document
            .querySelector('.character-filter-row [role="status"]')
            ?.textContent.match(/\d{5}/),
        null,
        { timeout: 60000 },
      );
      const scroller = win.locator(".character-scroll");
      await scroller.hover();
      for (let i = 0; i < 60; i += 1) {
        await win.mouse.wheel(0, 900);
        await win.waitForTimeout(60);
      }
      await win.waitForTimeout(300);
      // 黑屏回归：滚动绝不能卸载 React 根，也不能抛 pageerror。
      const state = await win.evaluate(() => ({
        rootKids: document.getElementById("root")?.childElementCount ?? -1,
        cards: document.querySelectorAll(".character-card").length,
        top: Math.round(
          document.querySelector(".character-scroll")?.scrollTop ?? -1,
        ),
      }));
      assert(state.rootKids > 0, `React 根被卸载：${JSON.stringify(state)}`);
      assert(state.cards > 0, `滚动后没有卡片：${JSON.stringify(state)}`);
      assert(state.top > 0, `滚动没有生效：${JSON.stringify(state)}`);
      assert(!errors.length, `滚动时抛错：${errors.join(" | ")}`);
      // 滚回顶部（走真实滚轮，保证虚拟窗口状态同步），供后续拖拽检查使用。
      for (let i = 0; i < 40; i += 1) {
        const top = await scroller.evaluate((e) => e.scrollTop);
        if (top === 0) break;
        await win.mouse.wheel(0, -1200);
        await win.waitForTimeout(40);
      }
      assert.equal(await scroller.evaluate((e) => e.scrollTop), 0);
      // 恢复上一项检查留下的筛选状态，后续拖拽检查依赖「人物 Hoshino」这张卡在列表里。
      await win.getByLabel("搜索资源").fill("星野");
      await win
        .getByRole("button", {
          name: "人物 Hoshino (Blue Archive)",
          exact: true,
        })
        .waitFor({ timeout: 30000 });
    },
  );
  await check(
    "Dragging the actual Hoshino portrait adds a managed image and independent identity atomically; undo/redo restores both",
    async () => {
      const card = win.getByRole("button", {
          name: "人物 Hoshino (Blue Archive)",
          exact: true,
        }),
        canvas = win.getByTestId("canvas"),
        r = await canvas.boundingBox(),
        v = (await read()).workspace.viewport,
        transfer = await win.evaluateHandle(() => new DataTransfer());
      await card.dispatchEvent("dragstart", { dataTransfer: transfer });
      await canvas.dispatchEvent("drop", {
        dataTransfer: transfer,
        clientX: r.x + v.x + 1250 * v.zoom,
        clientY: r.y + v.y + 650 * v.zoom,
      });
      await win.waitForFunction(
        (n) => window.__canvasRead().project.nodes.length === n + 1,
        p.nodes.length,
      );
      let q = await read(),
        n = q.nodes.at(-1);
      placedId = n.id;
      assert(Math.abs(n.x - 1250) <= 1 / v.zoom);
      assert(Math.abs(n.y - 650) <= 1 / v.zoom);
      assert(n.description.includes("hoshino_(blue_archive)"));
      assert.equal(n.layoutLabel, "character");
      assert.equal(
        q.entities.find((e) => e.id === n.entityId).character.id,
        "hoshino_(blue_archive)",
      );
      assert(q.assets.at(-1).managed);
      assert(fs.existsSync(q.assets.at(-1).path));
      assert.deepEqual(q.regions, p.regions);
      await win
        .getByRole("button", { name: "撤销 Ctrl Z", exact: true })
        .click();
      assert.equal((await read()).nodes.length, p.nodes.length);
      assert.equal((await read()).entities.length, p.entities.length);
      await win
        .getByRole("button", { name: "重做 Ctrl Shift Z", exact: true })
        .click();
      assert.equal((await read()).nodes.at(-1).id, placedId);
      await layer(placedId);
      baseline = await read();
      assert.equal(
        await win.getByLabel("WD14 初始标签", { exact: true }).count(),
        0,
      );
      assert.equal(
        await win
          .getByRole("button", { name: "扩写创作", exact: true })
          .count(),
        1,
      );
    },
  );
  await check(
    "Online Animadex endpoint and lazy real artwork load through the configured proxy",
    async () => {
      await win.getByLabel("搜索资源").fill("hoshino");
      await win.getByLabel("人物库来源").selectOption("online");
      await win
        .getByRole("button", {
          name: "人物 Hoshino (Blue Archive)",
          exact: true,
        })
        .waitFor();
      await win.waitForFunction(() =>
        [...document.querySelectorAll(".character-card img")].some(
          (i) =>
            i.alt === "Hoshino (Blue Archive)" &&
            i.complete &&
            i.naturalWidth > 0,
        ),
      );
      assert.equal((await read()).assets.length, baseline.assets.length);
    },
  );
  await check(
    "Real selected LLM expands the placed character's action from its library identity and real complex-canvas context",
    async () => {
      await layer(placedId);
      await win
        .getByLabel("右栏反推指导词")
        .fill(
          "让她坐在木椅上喝茶，身体向左侧转，双手捧着白瓷茶杯，柔和的侧光，只描述选中人物。保留角色身份和核心外观。",
        );
      await win.getByRole("button", { name: "扩写创作", exact: true }).click();
      creativeJob = await latestJob();
      fs.writeFileSync(
        path.join(run, "creation-job.json"),
        JSON.stringify(creativeJob, null, 2),
      );
      assert.equal(
        creativeJob.status,
        "completed",
        JSON.stringify(creativeJob.failures),
      );
      assert.equal(creativeJob.model, "deepseek-v4.1-flash");
      assert.equal(creativeJob.requests[0].wd14Tags.length, 0);
      assert.equal(creativeJob.requests[0].visionCalls, 1);
      await win.waitForFunction(
        (id) =>
          window.__canvasRead().project.nodes.find((n) => n.id === id).analysis
            ?.resultId,
        placedId,
      );
      const q = await read(),
        n = q.nodes.find((n) => n.id === placedId);
      assert(n.description.includes("hoshino_(blue_archive)"));
      assert(/tea|teacup|cup/i.test(n.description));
      assert(/pink|halo/i.test(n.description));
      standaloneCaption(n.description);
      assert.deepEqual(q.regions, p.regions);
      assert.deepEqual(
        q.nodes.filter((n) => n.id !== placedId),
        p.nodes,
      );
      await screenshot(app, win, {
        path: path.join(run, "character-action.png"),
      });
    },
  );
  await check(
    "Danbooru verifies the Chinese Denia alias and canonical tag even when Animadex has no record",
    async () => {
      const ref = await win.evaluate(() =>
        window.desktop.characterSearch("达妮娅", true),
      );
      fs.writeFileSync(
        path.join(run, "denia-lookup.json"),
        JSON.stringify(ref, null, 2),
      );
      assert.equal(ref.results.length, 1, JSON.stringify(ref));
      assert.equal(ref.results[0].id, "denia_(wuthering_waves)");
      assert.equal(ref.results[0].source, "danbooru");
      assert(
        ref.evidence.some(
          (e) =>
            e.tool === "danbooru" &&
            e.characterIds.includes("denia_(wuthering_waves)"),
        ),
      );
    },
  );
  await check(
    "A real manga girl's local WD14 result grounds a real Denia replacement with explicit scene composition and no changes to other people",
    async () => {
      await layer(girl.id);
      await win.getByRole("button", { name: "图片反推", exact: true }).click();
      await win
        .getByLabel("右栏反推指导词")
        .fill(
          "只把选中框里的女孩换人成鸣潮的达妮娅，保留原图服装、身体动作和原图构图。把原图具体的景别、坐姿、朝向、手的位置和身后人物位置写清楚。最终用于纯文生图，生成模型看不到参考图。不要改变后面的男人。",
        );
      await win.getByRole("button", { name: "开始反推", exact: true }).click();
      replacementJob = await latestJob(creativeJob.id);
      fs.writeFileSync(
        path.join(run, "replacement-job.json"),
        JSON.stringify(replacementJob, null, 2),
      );
      assert.equal(
        replacementJob.status,
        "completed",
        JSON.stringify(replacementJob.failures),
      );
      assert(replacementJob.requests[0].wd14Tags.length > 5);
      assert.equal(
        replacementJob.options.replacements[girl.id].id,
        "denia_(wuthering_waves)",
      );
      assert(replacementJob.research.some((e) => e.tool === "danbooru"));
      assert(
        replacementJob.research.some(
          (e) => e.tool === "web_search" && e.sources.length,
        ),
      );
      assert(replacementJob.requests[0].researchCalls >= 1);
      await win.waitForFunction(
        (id) =>
          window.__canvasRead().project.regions.find((r) => r.id === id)
            .analysis?.resultId,
        girl.id,
      );
      const q = await read(),
        r = q.regions.find((r) => r.id === girl.id);
      assert(r.analysis.wd14.tags.length > 5);
      assert(r.description.includes("denia_(wuthering_waves)"));
      assert(/sit|seated|lap|hands|torso/i.test(r.description));
      standaloneCaption(r.description);
      assert.deepEqual(r.crop, girl.crop);
      assert.deepEqual(
        q.regions.filter((r) => r.id !== girl.id),
        p.regions.filter((r) => r.id !== girl.id),
      );
      assert.equal(
        q.entities.find((e) => e.id === r.entityId).character.id,
        "denia_(wuthering_waves)",
      );
      assert.equal(
        q.entities.find(
          (e) => e.id === q.nodes.find((n) => n.id === placedId).entityId,
        ).character.id,
        "hoshino_(blue_archive)",
      );
      await screenshot(app, win, {
        path: path.join(run, "denia-local-result.png"),
      });
    },
  );
  await check(
    "Editable results regenerate the copied whole-canvas MOSS; save/restart retains each character binding and metadata",
    async () => {
      await layer(placedId);
      edited = (await finalText()) + " A small white saucer rests beside her.";
      await win.getByLabel("LLM 最终反推", { exact: true }).fill(edited);
      await win.getByLabel("LLM 最终反推", { exact: true }).press("Tab");
      const c = await full();
      assert(c.prompt.includes("denia_(wuthering_waves)"));
      assert(c.prompt.includes("hoshino_(blue_archive)"));
      assert(c.prompt.includes("saucer"));
      const before = await read();
      await win.keyboard.press("Control+s");
      await win.waitForTimeout(600);
      await hidden();
      await screenshot(app, win, { path: path.join(run, "complete-moss.png") });
      await close();
      await start();
      const after = await read();
      assert.deepEqual(after.nodes, before.nodes);
      assert.deepEqual(after.regions, before.regions);
      assert.deepEqual(after.entities, before.entities);
      await close();
    },
  );
  assert.equal(hash(source), sourceHash);
  assert.equal(hash(index), indexHash);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        run,
        hidden: true,
        model: "opencode-go/deepseek-v4.1-flash",
        realComplexImages: true,
        sourceUnchanged: true,
        indexUnchanged: true,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  if (win)
    await screenshot(app, win, { path: path.join(run, "failure.png") }).catch(
      () => {},
    );
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
