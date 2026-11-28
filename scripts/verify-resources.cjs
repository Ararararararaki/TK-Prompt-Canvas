const screenshot = require("./test-capture.cjs");
const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  sharp = require("sharp");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "resources-" + Date.now()),
  packaged = process.env.TK_CANVAS_TEST_EXE;
fs.mkdirSync(run, { recursive: true });
const checks = [],
  errors = [];
let app, win;
const read = () => win.evaluate(() => window.__canvasRead());
const wait = (fn) => win.waitForFunction(fn, null, { timeout: 15000 });
async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}
async function start() {
  const env = { ...process.env, TK_CANVAS_DATA: path.join(run, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({
    executablePath: packaged,
    args: packaged ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
    timeout: 30000,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errors.push(String(e)));
  await wait(
    () =>
      window.__canvasRead?.().ready &&
      document.querySelector('[data-testid="canvas"] canvas'),
  );
}
(async () => {
  const source = path.join(run, "originals"),
    nested = path.join(source, "nested");
  fs.mkdirSync(nested, { recursive: true });
  const image = path.join(run, "sample.png");
  await sharp({
    create: { width: 160, height: 120, channels: 4, background: "#bca777" },
  })
    .png()
    .toFile(image);
  const hash = crypto
    .createHash("sha256")
    .update(fs.readFileSync(image))
    .digest("hex");
  for (let i = 0; i < 1000; i++)
    fs.copyFileSync(
      image,
      path.join(
        i % 2 ? source : nested,
        `item-${String(i).padStart(4, "0")}.png`,
      ),
    );
  await start();
  await check(
    "Empty canvas has no central floating onboarding; import icons share the tabs row",
    async () => {
      assert.equal(await win.locator(".empty-canvas").count(), 0);
      assert.equal(
        await win.getByText("让灵感有迹可循", { exact: true }).count(),
        0,
      );
      const folder = await win
          .getByRole("button", { name: "导入文件夹及子目录", exact: true })
          .boundingBox(),
        imageButton = await win
          .getByRole("button", { name: "导入本地图片", exact: true })
          .boundingBox(),
        tabs = await win.locator(".resource-tabs").boundingBox();
      assert(
        folder.width <= 30 &&
          imageButton.width <= 30 &&
          folder.y >= tabs.y &&
          folder.y < tabs.y + tabs.height,
      );
      assert.equal(await win.locator(".library-footer").count(), 0);
      await screenshot(app, win, { path: path.join(run, "compact-empty.png") });
    },
  );
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, image);
  await win.getByRole("button", { name: "导入本地图片", exact: true }).click();
  await wait(() => window.__canvasRead().project.assets.length === 1);
  await check(
    "Right-click edits name, tags and caption, is undoable, and leaves existing instances independent",
    async () => {
      await win
        .getByRole("button", { name: "资源 sample.png", exact: true })
        .click({ button: "right" });
      await win
        .getByRole("menuitem", { name: "编辑名称、标签与提示词", exact: true })
        .click();
      await win
        .getByRole("textbox", { name: "素材名称", exact: true })
        .fill("测试物件");
      await win
        .getByRole("textbox", { name: "素材标签", exact: true })
        .fill("家具, wooden prop");
      await win
        .getByRole("textbox", { name: "素材提示词", exact: true })
        .fill("a small golden wooden object");
      await win
        .getByRole("button", { name: "保存素材描述", exact: true })
        .click();
      let state = await read();
      assert.equal(
        state.project.assets[0].metadata.description,
        "a small golden wooden object",
      );
      assert.equal(state.project.nodes[0].description, "");
      await win.keyboard.press("Control+z");
      await wait(
        () => window.__canvasRead().project.assets[0].name === "sample.png",
      );
      await win.keyboard.press("Control+y");
      await wait(
        () => window.__canvasRead().project.assets[0].name === "测试物件",
      );
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("wooden prop");
      assert.equal(await win.locator(".asset-virtual .asset").count(), 1);
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("");
    },
  );
  await check(
    "Real HTML5 drag inherits caption, creates independent geometry and compiles live MOSS bbox",
    async () => {
      await win
        .getByRole("button", { name: "资源 测试物件", exact: true })
        .dragTo(win.getByTestId("canvas"), {
          targetPosition: { x: 260, y: 180 },
        });
      await wait(() => window.__canvasRead().project.nodes.length === 2);
      const state = await read(),
        node = state.project.nodes[1];
      assert.equal(node.description, "a small golden wooden object");
      assert.equal(node.entityId, null);
      // Explicit sync updates existing instances only when the user checks the option.
      await win
        .getByRole("button", { name: "资源 测试物件", exact: true })
        .click({ button: "right" });
      await win
        .getByRole("menuitem", { name: "编辑名称、标签与提示词", exact: true })
        .click();
      await win.getByRole("checkbox", { name: /同时更新画布上/ }).check();
      await win
        .getByRole("button", { name: "保存素材描述", exact: true })
        .click();
      await win
        .getByRole("button", { name: "完整提示词", exact: true })
        .click();
      assert.equal(
        await win.getByLabel("全局提示词", { exact: true }).count(),
        0,
      );
      const { compileScene } = require("../desktop/shared/moss/adapter");
      const draft = compileScene((await read()).project, { clip: true }).draft;
      assert.equal(draft.items.length, 2);
      assert.deepEqual(
        draft.items[1].bbox,
        // Layout 的 bbox 是画布世界坐标的整数像素框（adapter 逐边 Math.round），
        // 拖入位置可能是 266.666…，所以期望值也必须取整，不能再按 2 位小数比。
        [node.x, node.y, node.x + node.width, node.y + node.height].map(
          Math.round,
        ),
      );
      assert.equal(draft.items[1].caption, node.description);
      await win
        .getByRole("button", { name: "复制完整 MOSS", exact: true })
        .click();
      const prompt = JSON.parse(
        await app.evaluate(async ({ clipboard }) => clipboard.readText()),
      );
      assert.equal(prompt.bbox_format, "yxyx");
      assert.equal(prompt.items.length, 2);
      await screenshot(app, win, { path: path.join(run, "asset-moss.png") });
    },
  );
  let stopped;
  await check(
    "Folder import can be terminated from the UI; accepted assets remain and no more images arrive",
    async () => {
      await app.evaluate(({ dialog }, folder) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [folder],
        });
      }, source);
      await win
        .getByRole("button", { name: "导入文件夹及子目录", exact: true })
        .click();
      await wait(() => window.__canvasRead().project.assets.length > 1);
      await win.getByRole("button", { name: "终止导入", exact: true }).click();
      await win
        .getByTestId("folder-progress")
        .getByText("已终止", { exact: true })
        .waitFor();
      stopped = await win.evaluate(() =>
        window.desktop.folderStatus(window.__canvasRead().project.id),
      );
      assert(stopped.imported > 0 && stopped.imported < 1000);
      assert.equal(stopped.phase, "cancelled");
      await win.waitForTimeout(1300);
      const later = await win.evaluate(() =>
        window.desktop.folderStatus(window.__canvasRead().project.id),
      );
      assert.equal(later.imported, stopped.imported);
      assert.equal((await read()).project.assets.length, stopped.imported + 1);
      const box = await win.getByTestId("folder-progress").boundingBox();
      assert(box.height <= 40);
      await assert.rejects(
        () => win.evaluate((id) => window.desktop.folderResume(id), stopped.id),
        /已终止/,
      );
      await screenshot(app, win, { path: path.join(run, "cancelled.png") });
    },
  );
  await check(
    "Asset keyboard menu and Escape work; captions and cancelled state survive a real restart",
    async () => {
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("测试物件");
      await win
        .getByRole("button", { name: "资源 测试物件", exact: true })
        .focus();
      await win.keyboard.press("Shift+F10");
      await win
        .getByRole("menuitem", { name: "编辑名称、标签与提示词" })
        .waitFor();
      await win.keyboard.press("Escape");
      assert.equal(await win.getByRole("menu").count(), 0);
      const closed = app.waitForEvent("close");
      await win.getByRole("button", { name: "关闭", exact: true }).click();
      await closed;
      app = null;
      await start();
      const state = await read();
      assert.equal(state.project.schemaVersion, 6);
      assert.equal(
        state.project.assets.find((a) => a.name === "测试物件").metadata
          .description,
        "a small golden wooden object",
      );
      const status = await win.evaluate(() =>
        window.desktop.folderStatus(window.__canvasRead().project.id),
      );
      assert.equal(status.phase, "cancelled");
      assert.equal(status.imported, stopped.imported);
      assert.equal(
        crypto
          .createHash("sha256")
          .update(fs.readFileSync(image))
          .digest("hex"),
        hash,
      );
      assert.equal(errors.length, 0, errors.join("\n"));
    },
  );
  await check(
    "Real licensed object gallery shows PNG previews without adding the whole catalog to the project",
    async () => {
      const before = (await read()).project.assets.length;
      await win.getByRole("button", { name: "物件", exact: true }).click();
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("");
      await win.waitForFunction(
        () =>
          document.querySelectorAll(".object-card img").length > 0 &&
          [...document.querySelectorAll(".object-card img")].every(
            (img) => img.complete && img.naturalWidth > 0,
          ),
      );
      const catalog = await win.evaluate(() => window.desktop.objectCatalog());
      assert(catalog.items.length >= 1000);
      assert.equal(catalog.errors.length, 0);
      assert.equal((await read()).project.assets.length, before);
      const tabBox = await win.locator(".resource-tabs").boundingBox(),
        actions = await win.locator(".resource-actions").boundingBox();
      assert(actions.x + actions.width <= tabBox.x + tabBox.width);
      await screenshot(app, win, {
        path: path.join(run, "object-library.png"),
      });
    },
  );
  await check(
    "Object drag uses authored caption and tight alpha crop; editing the project copy leaves the library intact",
    async () => {
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("红苹果");
      const before = (await read()).project.nodes.length;
      await win
        .getByRole("button", { name: "物件 红苹果", exact: true })
        .dragTo(win.getByTestId("canvas"), {
          targetPosition: { x: 320, y: 260 },
        });
      await win.waitForFunction(
        (n) => window.__canvasRead().project.nodes.length === n + 1,
        before,
      );
      let state = await read(),
        node = state.project.nodes.at(-1),
        asset = state.project.assets.find((a) => a.id === node.sourceAssetId);
      assert.equal(
        node.description,
        "a glossy red apple with a single bright green leaf",
      );
      assert.equal(node.entityId, null);
      assert.deepEqual(node.crop, asset.metadata.crop);
      assert.equal(asset.managed, true);
      assert(asset.path.includes("library"));
      assert.equal(Math.max(node.width, node.height), 150);
      const id = asset.id;
      await win
        .getByRole("button", { name: "物件 红苹果", exact: true })
        .click({ button: "right" });
      await win
        .getByRole("menuitem", { name: "编辑名称、标签与提示词", exact: true })
        .click();
      await win
        .getByRole("textbox", { name: "素材提示词", exact: true })
        .fill("a glossy red apple for this project");
      await win
        .getByRole("button", { name: "保存素材描述", exact: true })
        .click();
      await win
        .getByRole("button", { name: "物件 红苹果", exact: true })
        .dragTo(win.getByTestId("canvas"), {
          targetPosition: { x: 440, y: 280 },
        });
      await win.waitForFunction(
        (n) => window.__canvasRead().project.nodes.length === n + 2,
        before,
      );
      state = await read();
      assert.equal(state.project.nodes.at(-1).sourceAssetId, id);
      assert.equal(
        state.project.nodes.at(-1).description,
        "a glossy red apple for this project",
      );
      assert.equal(
        (await win.evaluate(() => window.desktop.objectCatalog())).items.find(
          (i) => i.name === "红苹果",
        ).metadata.description,
        "a glossy red apple with a single bright green leaf",
      );
    },
  );
  await check(
    "External relative-path library connects through native file dialog and survives restart without rewriting originals",
    async () => {
      const pack = path.join(run, "external-pack");
      fs.mkdirSync(pack);
      const png = path.join(pack, "chair.png");
      fs.copyFileSync(path.join(root, "objects/starter/images/chair.png"), png);
      const file = path.join(pack, "library.tkassets.json"),
        manifest = {
          format: "tk-object-library/1",
          id: "external-fixture",
          name: "外部家具库",
          items: [
            {
              id: "chair",
              name: "外部木椅",
              file: "chair.png",
              metadata: {
                description: "a wooden chair with a straight back",
                tags: ["木椅", "chair"],
                category: "家具",
                preferredSize: 180,
              },
            },
          ],
        };
      fs.writeFileSync(file, JSON.stringify(manifest));
      const bytes = fs.readFileSync(file),
        pngBytes = fs.readFileSync(png);
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
      }, file);
      await win
        .getByRole("button", { name: "连接外部物件库", exact: true })
        .click();
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("外部木椅");
      await win
        .getByRole("button", { name: "物件 外部木椅", exact: true })
        .dblclick();
      await wait(() =>
        window.__canvasRead().project.nodes.some((n) => n.name === "外部木椅"),
      );
      let asset = (await read()).project.assets.find(
        (a) => a.name === "外部木椅",
      );
      assert.equal(asset.path, png);
      assert.equal(asset.managed, false);
      const closed = app.waitForEvent("close");
      await win.getByRole("button", { name: "关闭", exact: true }).click();
      await closed;
      app = null;
      await start();
      const catalog = await win.evaluate(() => window.desktop.objectCatalog());
      assert.equal(catalog.libraries.filter((l) => !l.builtin).length, 1);
      assert(catalog.items.length >= 1001);
      assert.equal(
        (await read()).project.nodes.at(-1).description,
        manifest.items[0].metadata.description,
      );
      assert.deepEqual(fs.readFileSync(file), bytes);
      assert.deepEqual(fs.readFileSync(png), pngBytes);
      assert.equal(errors.length, 0, errors.join("\n"));
    },
  );
})()
  .catch(async (e) => {
    errors.push(String(e.stack || e));
    console.error(e);
    if (win)
      await screenshot(app, win, { path: path.join(run, "failure.png") }).catch(
        () => {},
      );
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify({ checks, errors, run }, null, 2),
    );
    if (app) {
      // A broken renderer must not leave an isolated test window blocking the runner.
      const timer = setTimeout(
        () =>
          void app
            .evaluate(({ BrowserWindow }) => {
              for (const w of BrowserWindow.getAllWindows()) w.destroy();
            })
            .catch(() => {}),
        5000,
      );
      await app.close().catch(() => {});
      clearTimeout(timer);
    }
    console.log(run);
  });
