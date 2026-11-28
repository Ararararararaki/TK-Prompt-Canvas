// Actual complex local references, actual selected bridge model, isolated project and data.
const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const {
  readProject,
  writeProject,
} = require("../desktop/electron/persistence");
const { AssetRegistry } = require("../desktop/electron/assets");
const { aiConfigSchema } = require("../desktop/shared/ai");
const { makeNode } = require("../desktop/shared/model");
const { compileScene } = require("../desktop/shared/moss/adapter");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "creation-real-" + Date.now()),
  data = path.join(run, "data"),
  source = path.join(
    root,
    "test-results/real-workspace-packaged-fixture/reviewed-complex.tkcanvas",
  );
fs.mkdirSync(data, { recursive: true });
const hash = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
let app, win;
const checks = [],
  errors = [];
const read = () => win.evaluate(() => window.__canvasRead().project);
async function check(name, fn) {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
}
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
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1680, height: 1050 }),
  );
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    },
    path.join(run, "creative.tkcanvas"),
  );
}
async function close() {
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
}
async function full() {
  await win.getByRole("button", { name: "完整提示词", exact: true }).click();
  const compiled = compileScene(await read(), { clip: true });
  assert(compiled.prompt, JSON.stringify(compiled.issues));
  assert.equal(
    await win.getByLabel("完整 MOSS 提示词", { exact: true }).inputValue(),
    compiled.prompt,
  );
  await win.getByRole("button", { name: "复制完整 MOSS", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    compiled.prompt,
  );
  return compiled;
}
(async () => {
  const beforeHash = hash(source),
    p = readProject(source),
    registry = new AssetRegistry(data);
  for (const a of p.assets) await registry.register(a.path, a);
  p.workspace = {
    ...p.workspace,
    left: 210,
    right: 315,
    layers: 160,
    dock: 280,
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
        wdModel: "",
        instruction:
          "Follow the user's regional creation requirement and supplied verified character record. Write useful English MOSS content.",
      }),
    ),
  );
  fs.mkdirSync(path.join(data, "characters"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "characters/settings.json"),
    JSON.stringify({
      version: 1,
      file: process.env.TK_CHARACTER_INDEX || path.join(root, "test-results", "anima_animadex.json.gz"),
    }),
  );
  await start();
  let id, geometry, job, edited;
  await check(
    "Draw a source-free creation box over a real complex manga/illustration canvas",
    async () => {
      await win
        .getByRole("button", { name: "框选创作区域", exact: true })
        .click();
      const c = await win.getByTestId("region-drawing").boundingBox(),
        v = (await read()).workspace.viewport;
      await win.mouse.move(c.x + v.x + 40 * v.zoom, c.y + v.y + 700 * v.zoom);
      await win.mouse.down();
      await win.mouse.move(
        c.x + v.x + 390 * v.zoom,
        c.y + v.y + 1000 * v.zoom,
        { steps: 12 },
      );
      await win.mouse.up();
      await win.waitForFunction(
        (n) => window.__canvasRead().project.nodes.length === n + 1,
        p.nodes.length,
      );
      const n = (await read()).nodes.at(-1);
      id = n.id;
      assert.equal(n.kind, "region");
      assert.equal(n.sourceAssetId, null);
      geometry = [n.x, n.y, n.width, n.height, n.rotation];
      assert.equal(
        await win.getByLabel("右栏反推预设", { exact: true }).count(),
        0,
      );
      assert(
        await win
          .getByRole("button", { name: "扩写创作", exact: true })
          .isVisible(),
      );
    },
  );
  await check(
    "Local character lookup supplies the real canonical tag and traits to one actual creation request, without WD14",
    async () => {
      await win
        .getByLabel("右栏反推指导词", { exact: true })
        .fill(
          "让星野在这个框里坐在木椅上喝茶，保留粉色头发、异色瞳和光环，穿白色短袖衬衫。只描写这个角色和椅子、茶杯，不要改动其他区域。",
        );
      await win
        .getByLabel("创作角色查库", { exact: true })
        .fill("hoshino_(blue_archive)");
      await win.getByRole("button", { name: "查库", exact: true }).click();
      await win.waitForFunction(
        () =>
          document.querySelector(".creation-bound-character") ||
          document.querySelector(".sidebar-character-matches"),
      );
      if (await win.locator(".sidebar-character-matches button").count())
        await win.locator(".sidebar-character-matches button").first().click();
      assert(
        (await win.locator(".creation-bound-character").textContent())
          .toLowerCase()
          .includes("hoshino"),
      );
      await win.getByRole("button", { name: "扩写创作", exact: true }).click();
      const end = Date.now() + 240000;
      let status = "";
      while (Date.now() < end) {
        const jobs = await win.evaluate(() => window.desktop.aiJobs());
        job = jobs.find((j) => j.kind === "create");
        if (job && job.stage !== status) {
          status = job.stage;
          console.log("STAGE " + status);
        }
        if (job && !["queued", "running"].includes(job.status)) break;
        await new Promise((r) => setTimeout(r, 700));
      }
      assert.equal(
        job?.status,
        "completed",
        JSON.stringify({ error: job?.error, failures: job?.failures }),
      );
      assert.equal(job.items.length, 1);
      assert.equal(job.requests[0].visionCalls, 1);
      assert.deepEqual(job.requests[0].wd14Tags, []);
      assert.equal(job.items[0].nodeId, id);
      assert.equal(job.items[0].assetId, null);
      await win.waitForFunction(
        (id) =>
          window.__canvasRead().project.nodes.find((n) => n.id === id)
            ?.description.length > 0,
        id,
      );
      const n = (await read()).nodes.find((n) => n.id === id);
      assert(n.description.includes("hoshino_(blue_archive)"));
      assert(n.tags.includes("hoshino_(blue_archive)"));
      assert(
        /pink.?hair/i.test(n.description) && /tea|teacup/i.test(n.description),
      );
      assert.deepEqual([n.x, n.y, n.width, n.height, n.rotation], geometry);
      assert.deepEqual((await read()).nodes.slice(0, -1), p.nodes);
      assert.equal(
        await win.getByLabel("WD14 初始标签", { exact: true }).count(),
        0,
      );
      assert.equal(
        await win.getByLabel("LLM 最终反推", { exact: true }).inputValue(),
        n.description,
      );
      fs.writeFileSync(
        path.join(run, "actual-creation-job.json"),
        JSON.stringify(job, null, 2),
      );
      await win.screenshot({ path: path.join(run, "actual-creation.png") });
    },
  );
  await check(
    "Editing, undo/redo and moving a creation region updates the copied full Layout without another model request",
    async () => {
      const editor = win.getByLabel("LLM 最终反推", { exact: true }),
        base = await editor.inputValue();
      await editor.fill(
        base + " A small white porcelain teacup rests in her hands.",
      );
      await editor.press("Tab");
      const expected = (await read()).nodes.find(
        (n) => n.id === id,
      ).description;
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      await win.keyboard.press("Control+z");
      await win.waitForFunction(
        ({ id, base }) =>
          window.__canvasRead().project.nodes.find((n) => n.id === id)
            .description === base,
        { id, base },
      );
      await win.keyboard.press("Control+y");
      await win.waitForFunction(
        ({ id, expected }) =>
          window.__canvasRead().project.nodes.find((n) => n.id === id)
            .description === expected,
        { id, expected },
      );
      const first = await full(),
        at = first.mapping.findIndex((m) => m.nodeIds.includes(id));
      assert(at >= 0);
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      const rect = await win.getByTestId("canvas").boundingBox(),
        v = (await read()).workspace.viewport,
        n = (await read()).nodes.find((n) => n.id === id);
      await win.mouse.move(
        rect.x + v.x + (n.x + n.width * 0.5) * v.zoom,
        rect.y + v.y + (n.y + n.height * 0.5) * v.zoom,
      );
      await win.mouse.down();
      await win.mouse.move(
        rect.x + v.x + (n.x + n.width * 0.5 + 45) * v.zoom,
        rect.y + v.y + (n.y + n.height * 0.5 - 35) * v.zoom,
        { steps: 10 },
      );
      await win.mouse.up();
      const moved = await full();
      assert.notDeepEqual(
        moved.draft.items[at].bbox,
        first.draft.items[at].bbox,
      );
      assert.equal(
        moved.draft.items[at].caption,
        first.draft.items[at].caption,
      );
      assert.equal(
        (await win.evaluate(() => window.desktop.aiJobs())).length,
        1,
      );
      fs.writeFileSync(path.join(run, "complete-moss.txt"), moved.prompt);
      edited = await read();
      await win.keyboard.press("Control+s");
      await win.waitForTimeout(500);
      await close();
      await start();
      assert.deepEqual((await read()).nodes, edited.nodes);
      assert.deepEqual((await read()).entities, edited.entities);
      await full();
      await close();
    },
  );
  await check(
    "Issue details use a viewport portal: first and last items remain clickable above and below the dock",
    async () => {
      const q = readProject(path.join(run, "creative.tkcanvas"));
      for (let i = 0; i < 24; i++)
        q.nodes.push(
          makeNode({
            kind: "region",
            name: "未填写测试区域 " + i,
            x: 10,
            y: 10,
            width: 30,
            height: 30,
          }),
        );
      q.workspace.dock = 450;
      writeProject(path.join(data, "recovery.tkcanvas"), q);
      await start();
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setBounds({
          width: 1280,
          height: 780,
        }),
      );
      for (const mode of ["expanded", "collapsed"]) {
        if (mode === "collapsed")
          await win
            .getByRole("button", {
              name: "展开或收起提示词工作台",
              exact: true,
            })
            .click();
        await win
          .getByRole("button", { name: "查看结果问题详情", exact: true })
          .click();
        const dialog = win.getByRole("dialog", {
          name: "结果问题详情",
          exact: true,
        });
        await dialog.waitFor();
        assert.notEqual(
          await dialog.evaluate((el) => getComputedStyle(el).backgroundColor),
          "rgba(0, 0, 0, 0)",
        );
        const bounds = await dialog.boundingBox(),
          viewport = await win.evaluate(() => ({
            width: innerWidth,
            height: innerHeight,
          }));
        assert(
          bounds.x >= 0 &&
            bounds.y >= 0 &&
            bounds.x + bounds.width <= viewport.width &&
            bounds.y + bounds.height <= viewport.height,
        );
        assert.equal(
          await dialog.evaluate((el) => el.parentElement === document.body),
          true,
        );
        const last = dialog.getByRole("button").last();
        await last.scrollIntoViewIfNeeded();
        assert(
          await last.evaluate((el) => {
            const r = el.getBoundingClientRect(),
              hit = document.elementFromPoint(
                r.x + r.width / 2,
                r.y + r.height / 2,
              );
            return el === hit || el.contains(hit);
          }),
        );
        await win.screenshot({
          path: path.join(run, "issues-" + mode + ".png"),
        });
        await win.keyboard.press("Escape");
        assert.equal(await dialog.count(), 0);
      }
      await close();
    },
  );
  assert.equal(hash(source), beforeHash);
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        source,
        sourceHash: beforeHash,
        actualModelCalls: 1,
        formalDataWrites: false,
        run,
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
