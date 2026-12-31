const screenshot = require("./test-capture.cjs");
const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const run = path.join(root, "test-results", "asset-management-" + Date.now());
const packaged = process.env.TK_CANVAS_TEST_EXE;
fs.mkdirSync(run, { recursive: true });

const checks = [];
const errors = [];
let app;
let win;

const read = () => win.evaluate(() => window.__canvasRead());
const wait = (fn, arg) => win.waitForFunction(fn, arg, { timeout: 15000 });

async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}

async function start() {
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({
    executablePath: packaged,
    args: packaged ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
    timeout: 30000,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errors.push(String(e)));
  await wait(() => window.__canvasRead?.().ready);
  // This legacy suite exercises graph nodes. The default workspace is now the puzzle stage.
  await win.getByRole("button", {name:"节点连线",exact:true}).click();
  const visibility = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return {
      visible: w.isVisible(),
      focused: w.isFocused(),
      focusable: w.isFocusable(),
    };
  });
  assert.deepEqual(visibility, {
    visible: false,
    focused: false,
    focusable: false,
  });
}

(async () => {
  const folder = path.join(run, "sample-images");
  fs.mkdirSync(folder, { recursive: true });
  const colors = [
    "#c97a6d",
    "#6d9dc9",
    "#7ec98a",
    "#c9b26d",
    "#9f7ec9",
    "#6dc9bd",
  ];
  const files = [];
  for (let i = 0; i < 6; i++) {
    const name =
      i === 0
        ? "%2026-09-04% 竖图测试_01.png"
        : `测试素材-${String(i + 1).padStart(2, "0")}.png`;
    const file = path.join(folder, name);
    // Vertical portrait images to verify contain vs cover display modes.
    await sharp({
      create: {
        width: 400,
        height: 640,
        channels: 4,
        background: colors[i],
      },
    })
      .png()
      .toFile(file);
    files.push(file);
  }
  const extraNodeFile = path.join(run, "节点专属图.png");
  await sharp({
    create: { width: 480, height: 320, channels: 4, background: "#4a6fa5" },
  })
    .png()
    .toFile(extraNodeFile);

  await start();

  await check("Import folder into Project Assets and verify grid/compact/list/fit modes persist across restart", async () => {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [dir],
      });
    }, folder);
    await win
      .getByRole("button", { name: "导入文件夹及子目录", exact: true })
      .click();
    await wait(() => window.__canvasRead().project.assets.length === 6);

    await win.getByRole("button", {name:"查看所有图片",exact:true}).click();
    // Default grid + contain mode renders portrait images cleanly including % filename.
    const firstImg = win
      .getByRole("button", { name: "资源 %2026-09-04% 竖图测试_01.png", exact: true })
      .locator("img");
    await firstImg.waitFor();
    const fitDefault = await firstImg.evaluate(
      (img) => getComputedStyle(img).objectFit,
    );
    assert.equal(fitDefault, "contain");
    await screenshot(app, win, { path: path.join(run, "mode-grid-contain.png") });

    // Switch to cover, then compact, then list.
    await win.getByRole("button", { name: "切换为铺满裁切", exact: true }).click();
    assert.equal(
      await firstImg.evaluate((img) => getComputedStyle(img).objectFit),
      "cover",
    );
    await win.getByRole("button", { name: "切换为完整比例显示", exact: true }).click();
    await win.getByRole("button", { name: "紧凑小图视图", exact: true }).click();
    assert(await win.locator(".asset-mode-compact").count());
    await screenshot(app, win, { path: path.join(run, "mode-compact.png") });

    await win.getByRole("button", { name: "详细列表视图", exact: true }).click();
    assert(await win.locator(".asset-mode-list").count());
    await screenshot(app, win, { path: path.join(run, "mode-list.png") });

    // Switch back to compact and restart to verify persistence.
    await win.getByRole("button", { name: "紧凑小图视图", exact: true }).click();
    await win.getByLabel("素材排序方式").selectOption("added-desc");
    const closed = app.waitForEvent("close");
    await win.getByRole("button", { name: "关闭", exact: true }).click();
    await closed;
    app = null;

    await start();
    assert(await win.locator(".asset-mode-compact").count());
    assert.equal(await win.getByLabel("素材排序方式").inputValue(), "added-desc");
    await win.getByRole("button", { name: "标准网格视图", exact: true }).click();
    await win.getByLabel("素材排序方式").selectOption("added-asc");
  });

  await check("Batch marquee drag selection selects multiple items, deletes unused immediately, and supports Ctrl+Z undo", async () => {
    await win.getByRole("button", { name: "批量框选模式", exact: true }).click();
    assert(await win.locator(".asset-browser.batch-mode").count());
    const card0 = await win
      .getByRole("button", { name: "资源 %2026-09-04% 竖图测试_01.png", exact: true })
      .boundingBox();
    const card3 = await win
      .getByRole("button", { name: "资源 测试素材-04.png", exact: true })
      .boundingBox();
    await win.mouse.move(card0.x + 8, card0.y + 8);
    await win.mouse.down();
    await win.mouse.move(card3.x + card3.width - 8, card3.y + card3.height - 8, {
      steps: 8,
    });
    await screenshot(app, win, { path: path.join(run, "marquee-dragging.png") });
    await win.mouse.up();

    const selectedCount = await win.locator(".asset.selected").count();
    assert(selectedCount >= 4, `expected >=4 marquee selected, got ${selectedCount}`);

    // Delete unused assets directly without modal, then undo with Ctrl+Z.
    await win.getByTestId("asset-batch-bar").locator(".asset-delete-inline").click();
    await wait(
      (expected) => window.__canvasRead().project.assets.length === expected,
      6 - selectedCount,
    );
    await win.keyboard.press("Control+z");
    await wait(() => window.__canvasRead().project.assets.length === 6);
    await win.getByRole("button", { name: "批量框选模式", exact: true }).click();
  });

  await check("Deleting an in-use asset offers detach (keep node), and node can save it back to Assets", async () => {
    // Place asset #1 on workflow canvas.
    await win
      .getByRole("button", { name: "资源 测试素材-02.png", exact: true })
      .press("Enter");
    await win.getByRole("menuitem", { name: /^仅添加图片/ }).click();
    await wait(() => window.__canvasRead().project.promptGraph.nodes.length === 1);

    // Right-click that asset in library and remove it -> shows in-use confirm.
    await win
      .getByRole("button", { name: "资源 测试素材-02.png", exact: true })
      .click({ button: "right" });
    await win.getByRole("menuitem", { name: /从项目素材移除/ }).click();
    await win.getByRole("alertdialog", { name: "确认移除已引用素材" }).waitFor();
    await screenshot(app, win, { path: path.join(run, "delete-in-use-confirm.png") });

    // Choose detach: removed from Assets sidebar, workflow node stays intact!
    await win
      .getByRole("button", { name: "移出素材库（保留画布节点）", exact: true })
      .click();
    await wait(
      () =>
        window.__canvasRead().project.assets.filter((a) => a.inLibrary !== false)
          .length === 5,
    );
    assert.equal((await read()).project.promptGraph.nodes.length, 1);
    assert.equal(
      await win
        .getByRole("button", { name: "资源 测试素材-02.png", exact: true })
        .count(),
      0,
    );

    // Workflow card footer now shows "存入素材" button AND sidebar shows banner!
    await win.getByText("画布有 1 张节点图未入素材").waitFor();
    const cardSaveBtn = win
      .locator(".graph-card")
      .first()
      .getByRole("button", { name: "存入素材", exact: true });
    await cardSaveBtn.waitFor();
    await screenshot(app, win, { path: path.join(run, "node-save-to-assets.png") });
    await cardSaveBtn.click();

    await wait(
      () =>
        window.__canvasRead().project.assets.filter((a) => a.inLibrary !== false)
          .length === 6,
    );
    await win
      .getByRole("button", { name: "资源 测试素材-02.png", exact: true })
      .waitFor();
  });

  await check("Disabling auto-archive keeps newly added node image node-only until saved to Assets", async () => {
    await win
      .getByRole("button", { name: "节点新图自动存入素材", exact: true })
      .click();
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [file],
      });
    }, extraNodeFile);
    await win.getByRole("button", { name: "添加参考图", exact: true }).click();
    await win.getByRole("menuitem", { name: /^仅添加图片/ }).click();
    await wait(() => window.__canvasRead().project.promptGraph.nodes.length === 2);

    // Should NOT appear in library yet, but exists for the node.
    const state = await read();
    const added = state.project.assets.find((a) => a.name === "节点专属图.png");
    assert(added);
    assert.equal(added.inLibrary, false);
    assert.equal(
      await win
        .getByRole("button", { name: "资源 节点专属图.png", exact: true })
        .count(),
      0,
    );

    // Save via right-click menu on the workflow node.
    const nodeCard = win.locator('.graph-card[aria-label="节点专属图.png"]');
    await nodeCard.click({ button: "right" });
    await win.getByRole("menuitem", { name: "存入项目素材", exact: true }).click();
    await win
      .getByRole("button", { name: "资源 节点专属图.png", exact: true })
      .waitFor();

    // Right-click menu now offers "在素材中定位".
    await nodeCard.click({ button: "right" });
    await win.getByRole("menuitem", { name: "在素材中定位", exact: true }).click();
    await wait(() =>
      document
        .querySelector('[aria-label="资源 节点专属图.png"]')
        ?.classList.contains("selected"),
    );

    // Re-enable auto-archive before closing.
    await win
      .getByRole("button", { name: "节点新图自动存入素材", exact: true })
      .click();
  });

  await check("Offline missing original file shows clean fallback instead of broken img and can be selected & deleted", async () => {
    // Delete one source file on disk and restart to simulate offline asset.
    fs.unlinkSync(files[5]);
    const closed = app.waitForEvent("close");
    await win.getByRole("button", { name: "关闭", exact: true }).click();
    await closed;
    app = null;

    await start();
    const offlineCard = win.getByRole("button", {
      name: "资源 测试素材-06.png",
      exact: true,
    });
    await offlineCard.locator(".asset-offline-fallback").waitFor();
    await win.getByRole("button", { name: /选离线\(1\)/ }).click();
    await win.getByTestId("asset-batch-bar").locator(".asset-delete-inline").click();
    await wait(
      () =>
        !window
          .__canvasRead()
          .project.assets.some((a) => a.name === "测试素材-06.png"),
    );
    assert.equal(errors.length, 0, errors.join("\n"));
  });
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
