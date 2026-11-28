const screenshot = require("./test-capture.cjs");
const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const {
  readProject,
  writeProject,
} = require("../desktop/electron/persistence");
const { AssetRegistry } = require("../desktop/electron/assets");
const { compileScene } = require("../desktop/shared/moss/adapter");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "canvas-resize-" + Date.now()),
  data = path.join(run, "data");
fs.mkdirSync(data, { recursive: true });
let app, win;
const checks = [],
  errors = [];
const read = () => win.evaluate(() => window.__canvasRead().project);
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
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1680, height: 1050 }),
  );
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  assert(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every(
        (w) => !w.isVisible() && !w.isFocused(),
      ),
    ),
  );
  await app.evaluate(
    ({ dialog }, f) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: f });
    },
    path.join(run, "resized.tkcanvas"),
  );
}
async function close() {
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
}
async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}
async function drag(label, dx, dy) {
  const r = await win
    .getByRole("button", { name: label, exact: true })
    .boundingBox();
  await win.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
  await win.mouse.down();
  await win.mouse.move(r.x + r.width / 2 + dx, r.y + r.height / 2 + dy, {
    steps: 12,
  });
  await win.mouse.up();
}
(async () => {
  const p = readProject(
      path.join(
        root,
        "test-results/real-workspace-packaged-1793728858084/reviewed-complex.tkcanvas",
      ),
    ),
    registry = new AssetRegistry(data);
  for (const a of p.assets) await registry.register(a.path, a);
  p.workspace = {
    ...p.workspace,
    left: 200,
    right: 280,
    layers: 160,
    dock: 260,
    viewport: { x: 45, y: 45, zoom: 0.35 },
  };
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  await start();
  await check(
    "Dragging right edge changes only canvas width in one undoable command; real image geometry remains unchanged",
    async () => {
      const n = (await read()).audit.length;
      await drag("拖拽调整画布宽度", 64 * 0.35, 0);
      let q = await read();
      assert.equal(q.canvas.width, p.canvas.width + 64);
      assert.equal(q.canvas.height, p.canvas.height);
      assert.equal(q.audit.length, n + 1);
      assert.deepEqual(q.nodes, p.nodes);
      assert.deepEqual(q.regions, p.regions);
      await win.keyboard.press("Control+z");
      assert.deepEqual((await read()).canvas, p.canvas);
      await win.keyboard.press("Control+y");
      assert.equal((await read()).canvas.width, p.canvas.width + 64);
    },
  );
  await check(
    "Bottom and corner handles resize at zoom; Escape cancels a live preview without committing",
    async () => {
      await drag("拖拽调整画布高度", 0, 32 * 0.35);
      assert.equal((await read()).canvas.height, p.canvas.height + 32);
      await drag("拖拽调整画布大小", 48 * 0.35, 48 * 0.35);
      const before = await read();
      assert.equal(before.canvas.width, p.canvas.width + 112);
      assert.equal(before.canvas.height, p.canvas.height + 80);
      const r = await win
        .getByRole("button", { name: "拖拽调整画布大小", exact: true })
        .boundingBox();
      await win.mouse.move(r.x + 7, r.y + 7);
      await win.mouse.down();
      await win.mouse.move(r.x + 70, r.y + 70, { steps: 8 });
      assert(await win.locator(".output-resize-size").isVisible());
      await win.keyboard.press("Escape");
      await win.mouse.up();
      assert.deepEqual((await read()).canvas, before.canvas);
      assert.equal((await read()).audit.length, before.audit.length);
    },
  );
  await check(
    "MOSS and output PNG use the new dimensions, retained after explicit save and restart, with every window hidden",
    async () => {
      const q = await read(),
        compiled = compileScene(q, { clip: true });
      assert(compiled.prompt);
      assert.equal(compiled.draft.width, q.canvas.width);
      assert.equal(compiled.draft.height, q.canvas.height);
      await win
        .getByRole("button", { name: "完整提示词", exact: true })
        .click();
      assert.equal(
        await win.getByLabel("完整 MOSS 提示词", { exact: true }).inputValue(),
        compiled.prompt,
      );
      await app.evaluate(
        ({ dialog }, f) => {
          dialog.showSaveDialog = async () => ({
            canceled: false,
            filePath: f,
          });
        },
        path.join(run, "resized-output.png"),
      );
      await win.getByRole("button", { name: "导出 PNG", exact: true }).click();
      await win.waitForFunction(() =>
        document.body.innerText.includes("已导出"),
      );
      const meta = await require("sharp")(
        path.join(run, "resized-output.png"),
      ).metadata();
      assert.equal(meta.width, q.canvas.width);
      assert.equal(meta.height, q.canvas.height);
      await app.evaluate(
        ({ dialog }, f) => {
          dialog.showSaveDialog = async () => ({
            canceled: false,
            filePath: f,
          });
        },
        path.join(run, "resized.tkcanvas"),
      );
      await win.keyboard.press("Control+s");
      await win.waitForTimeout(500);
      await screenshot(app, win, { path: path.join(run, "resized-ui.png") });
      await close();
      await start();
      assert.deepEqual((await read()).canvas, q.canvas);
      assert.deepEqual((await read()).nodes, p.nodes);
      await close();
    },
  );
  assert.deepEqual(errors, []);
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      { checks, hidden: true, realComplexImages: true, run },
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
