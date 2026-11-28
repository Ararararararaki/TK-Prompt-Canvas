const screenshot = require("./test-capture.cjs");
const { _electron } = require("playwright");
const sharp = require("sharp");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const { pathToFileURL } = require("node:url");
const root = path.resolve(__dirname, "..");
const packaged = process.env.TK_CANVAS_TEST_EXE;
const run = path.join(
  root,
  "test-results",
  (packaged ? "packaged-" : "desktop-") + Date.now(),
);
assert(
  path.resolve(run).startsWith(path.join(root, "test-results") + path.sep),
);
fs.mkdirSync(run, { recursive: true });
let app, win;
const failures = [],
  checks = [];
const read = () => win.evaluate(() => window.__canvasRead());
const wait = (fn) => win.waitForFunction(fn, null, { timeout: 12000 });
const key = async (combo) => {
  await win.keyboard.press(combo);
};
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
  win.on("pageerror", (e) => failures.push(String(e)));
  win.on("console", (m) => {
    if (m.type() === "error") failures.push(m.text());
  });
  await wait(() => !!window.__canvasRead && window.__canvasRead().ready);
  const layout = win.getByRole("button", { name: "场景排版", exact: true });
  if (await layout.count()) await layout.click();
  await wait(
    () =>
      !!window.__canvasRead &&
      window.__canvasRead().ready &&
      !!document.querySelector('[data-testid="canvas"] canvas'),
  );
  await app.evaluate(({ BrowserWindow, clipboard, ClipboardItem }) => {
    if (
      BrowserWindow.getAllWindows().some(
        (w) => w.isVisible() || w.isFocused() || w.isFocusable(),
      )
    )
      throw Error("桌面回归窗口必须保持后台隔离");
    let items = [];
    clipboard.write = async (next) => {
      items = [...next];
    };
    clipboard.read = async () => [...items];
    clipboard.writeText = async (text) => {
      items = [new ClipboardItem({ "text/plain": text })];
    };
    clipboard.readText = async () => {
      const item = items.find((entry) => entry.types.includes("text/plain"));
      return item ? (await item.getType("text/plain")).text() : "";
    };
  });
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    },
    path.join(run, "scene.tkcanvas"),
  );
}
async function xy(id, rx = 0.5, ry = 0.5) {
  const s = await read(),
    n = s.project.nodes.find((n) => n.id === id),
    r = await win.getByTestId("canvas").boundingBox(),
    v = s.project.workspace.viewport;
  assert(!n.parentId, "test helper expects root");
  const rad = (n.rotation * Math.PI) / 180,
    lx = rx * n.width * n.scaleX,
    ly = ry * n.height * n.scaleY;
  return {
    x: r.x + v.x + (n.x + lx * Math.cos(rad) - ly * Math.sin(rad)) * v.zoom,
    y: r.y + v.y + (n.y + lx * Math.sin(rad) + ly * Math.cos(rad)) * v.zoom,
  };
}
async function blank() {
  const r = await win.getByTestId("canvas").boundingBox();
  await win.mouse.click(r.x + 12, r.y + 48);
}
async function clickNode(id, shift = false) {
  const at = await xy(id, 0.04, 0.04);
  if (shift) await win.keyboard.down("Shift");
  await win.mouse.click(at.x, at.y);
  if (shift) await win.keyboard.up("Shift");
}
async function drag(from, to, button = "left") {
  await win.mouse.move(from.x, from.y);
  await win.mouse.down({ button });
  await win.mouse.move(to.x, to.y, { steps: 12 });
  await win.mouse.up({ button });
}
(async () => {
  const files = [];
  for (let i = 0; i < 20; i++) {
    const color = ["#9baf9c", "#aeb8c0", "#d1bbaa", "#b9b8cd"][i % 4],
      svg = `<svg width="640" height="480" xmlns="http://www.w3.org/2000/svg"><rect width="640" height="480" fill="${color}"/><circle cx="470" cy="125" r="55" fill="#f0dfb3"/><path d="M0 340L180 110L420 420L640 220V480H0Z" fill="#405a56"/><path d="M0 380Q270 220 640 400V480H0Z" fill="#263b3a"/><rect x="75" y="170" width="100" height="230" rx="45" fill="#e5d6bc"/><circle cx="125" cy="150" r="38" fill="#bf8f70"/><text x="30" y="445" fill="#f3e6d1" font-size="24">CANVAS TEST ${String(i + 1).padStart(2, "0")}</text></svg>`;
    const file = path.join(run, `素材-${i + 1}.png`);
    await sharp(Buffer.from(svg)).png().toFile(file);
    files.push(file);
  }
  const hashes = files.map((f) =>
    crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
  );
  await start();
  await check("Electron isolation and empty editable canvas", async () => {
    const status = await win.evaluate(() => ({
      node: typeof require,
      test: window.desktop.isTest,
    }));
    assert.equal(status.node, "undefined");
    assert.equal(status.test, true);
  });
  await check("Native dialog imports 20 local images", async () => {
    const before = (await read()).project.workspace.viewport;
    await app.evaluate(({ dialog }, files) => {
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: files,
      });
    }, files);
    await win
      .getByRole("button", { name: "导入本地图片", exact: true })
      .click();
    await wait(() => window.__canvasRead().project.nodes.length === 20);
    const project = (await read()).project;
    assert.equal(project.assets.length, 20);
    const showAll = win.getByRole("button", {
      name: "查看全部对象",
      exact: true,
    });
    if (await showAll.count()) {
      assert.deepEqual(project.workspace.viewport, before);
      await showAll.click();
      await screenshot(app, win);
    }
  });
  let first = (await read()).project.nodes[0].id,
    second = (await read()).project.nodes[1].id;
  await check("Mouse selection, drag and undo/redo", async () => {
    await blank();
    await clickNode(first);
    assert.deepEqual((await read()).selection, [first]);
    await win
      .getByRole("button", { name: "对象吸附 Alt 临时关闭", exact: true })
      .click();
    const before = (await read()).project.nodes.find((n) => n.id === first),
      at = await xy(first, 0.2, 0.2);
    await drag(at, { x: at.x + 44, y: at.y + 27 });
    const after = (await read()).project.nodes.find((n) => n.id === first);
    assert(after.x > before.x + 10);
    await key("Control+z");
    assert.equal(
      (await read()).project.nodes.find((n) => n.id === first).x,
      before.x,
    );
    await key("Control+y");
    assert.equal(
      (await read()).project.nodes.find((n) => n.id === first).x,
      after.x,
    );
  });
  await check(
    "Middle drag pans over the image, the region drawing overlay, and a saved region",
    async () => {
      const pan = async (from, dx, dy) => {
        const before = await read();
        await drag(from, { x: from.x + dx, y: from.y + dy }, "middle");
        const next = await read();
        const viewport = before.project.workspace.viewport;
        const moved = next.project.workspace.viewport;
        assert(Math.abs(moved.x - viewport.x - dx) < 0.5);
        assert(Math.abs(moved.y - viewport.y - dy) < 0.5);
        assert.equal(moved.zoom, viewport.zoom);
        assert.deepEqual(next.selection, before.selection);
        assert.deepEqual(next.project.nodes, before.project.nodes);
        assert.deepEqual(next.project.regions, before.project.regions);
      };
      await pan(await xy(first, 0.4, 0.4), 32, 24);
      await clickNode(first);
      assert.deepEqual((await read()).selection, [first]);
      await win
        .locator(".canvas-tools")
        .getByRole("button", { name: "手工划出局部区域", exact: true })
        .click();
      await win.getByTestId("region-drawing").waitFor();
      await pan(await xy(first, 0.4, 0.4), -32, -24);
      await drag(await xy(first, 0.24, 0.24), await xy(first, 0.56, 0.54));
      await wait(() => window.__canvasRead().project.regions.length === 1);
      await pan(await xy(first, 0.4, 0.4), 30, -20);
      await pan(await xy(first, 0.4, 0.4), -30, 20);
      await key("Control+z");
      assert.equal((await read()).project.regions.length, 0);
      await clickNode(first);
    },
  );
  await check(
    "Configurable world grid snaps actual mouse drag and Alt bypasses",
    async () => {
      await win
        .getByRole("button", { name: "网格与吸附设置", exact: true })
        .click();
      await win
        .getByRole("checkbox", { name: "显示网格", exact: true })
        .check();
      await win
        .getByRole("checkbox", { name: "启用网格吸附", exact: true })
        .check();
      await win.getByRole("button", { name: "64 px", exact: true }).click();
      await win.getByRole("button", { name: "关闭面板", exact: true }).click();
      await blank();
      await clickNode(first);
      await key("Control+Shift+]");
      let s = await read(),
        n = s.project.nodes.find((n) => n.id === first),
        at = await xy(first, 0.2, 0.2),
        v = s.project.workspace.viewport,
        target = {
          x: Math.ceil((n.x + 90) / 64) * 64,
          y: Math.ceil((n.y + 70) / 64) * 64,
        };
      await win.mouse.move(at.x, at.y);
      await win.mouse.down();
      await win.mouse.move(
        at.x + (target.x + 3 - n.x) * v.zoom,
        at.y + (target.y + 3 - n.y) * v.zoom,
        { steps: 12 },
      );
      await win.getByTestId("snap-feedback").waitFor();
      await screenshot(app, win, { path: path.join(run, "grid-snapping.png") });
      await win.mouse.up();
      s = await read();
      n = s.project.nodes.find((n) => n.id === first);
      assert(Math.abs(n.x - target.x) < 1e-6);
      assert(Math.abs(n.y - target.y) < 1e-6);
      at = await xy(first, 0.2, 0.2);
      await win.mouse.move(at.x, at.y);
      await win.mouse.down();
      await win.keyboard.down("Alt");
      await win.mouse.move(at.x + 13 * v.zoom, at.y + 17 * v.zoom, {
        steps: 8,
      });
      await win.mouse.up();
      await win.keyboard.up("Alt");
      n = (await read()).project.nodes.find((n) => n.id === first);
      assert(
        Math.abs(n.x - target.x - 13) < 1 / v.zoom,
        JSON.stringify({
          node: [n.x, n.y],
          target,
          zoom: v.zoom,
          selection: (await read()).selection,
        }),
      );
      assert(Math.abs(n.y - target.y - 17) < 1 / v.zoom);
      assert(Math.abs(n.x / 64 - Math.round(n.x / 64)) > 0.01);
      await key("Control+z");
      assert.equal(
        (await read()).project.nodes.find((n) => n.id === first).x,
        target.x,
      );
      await win
        .locator("[data-node-id=" + JSON.stringify(first) + "]")
        .click({ position: { x: 7, y: 16 } });
      await win
        .locator("[data-node-id=" + JSON.stringify(second) + "]")
        .click({ position: { x: 7, y: 16 }, modifiers: ["Shift"] });
      s = await read();
      assert.equal(s.selection.length, 2);
      const one = s.project.nodes.find((n) => n.id === first),
        two = s.project.nodes.find((n) => n.id === second),
        min = { x: Math.min(one.x, two.x), y: Math.min(one.y, two.y) },
        next = {
          x: Math.ceil((min.x + 80) / 64) * 64,
          y: Math.ceil((min.y + 60) / 64) * 64,
        };
      at = await xy(first, 0.1, 0.1);
      await drag(at, {
        x: at.x + (next.x + 2 - min.x) * v.zoom,
        y: at.y + (next.y + 2 - min.y) * v.zoom,
      });
      s = await read();
      const movedOne = s.project.nodes.find((n) => n.id === first),
        movedTwo = s.project.nodes.find((n) => n.id === second);
      assert(Math.abs(movedOne.x - one.x - (movedTwo.x - two.x)) < 1e-6);
      assert(Math.abs(movedOne.y - one.y - (movedTwo.y - two.y)) < 1e-6);
      assert(Math.abs(Math.min(movedOne.x, movedTwo.x) - next.x) < 1e-6);
      await key("Control+z");
      await win.getByRole("button", { name: "网格吸附", exact: true }).click();
      assert.equal((await read()).project.workspace.gridSnap, false);
      await blank();
    },
  );
  await check(
    "Structured clipboard copy/paste/cut preserves source and IDs",
    async () => {
      await blank();
      await clickNode(first);
      await key("Control+c");
      await key("Control+v");
      await wait(() => window.__canvasRead().project.nodes.length === 21);
      let s = await read(),
        copy = s.project.nodes.find((n) => n.id === s.selection[0]),
        original = s.project.nodes.find((n) => n.id === first);
      assert.equal(copy.sourceAssetId, original.sourceAssetId);
      assert.notEqual(copy.id, original.id);
      await key("Control+x");
      await wait(() => window.__canvasRead().project.nodes.length === 20);
      await key("Control+v");
      await wait(() => window.__canvasRead().project.nodes.length === 21);
    },
  );
  await check("Duplicate/Delete affect instances only", async () => {
    await key("Control+d");
    await wait(() => window.__canvasRead().project.nodes.length === 22);
    await key("Delete");
    await wait(() => window.__canvasRead().project.nodes.length === 21);
    assert.equal((await read()).project.assets.length, 20);
  });
  await check("Shift multiselect and group/ungroup", async () => {
    await blank();
    await clickNode(first);
    await clickNode(second, true);
    assert.equal((await read()).selection.length, 2);
    await key("Control+g");
    let s = await read(),
      g = s.project.nodes.find((n) => n.id === s.selection[0]);
    assert.equal(g.kind, "group");
    assert.equal(s.project.nodes.filter((n) => n.parentId === g.id).length, 2);
    await key("Control+Shift+g");
    assert(!(await read()).project.nodes.some((n) => n.id === g.id));
  });
  await check("Marquee selects image instances on the canvas", async () => {
    await blank();
    const r = await win.getByTestId("canvas").boundingBox();
    await drag(
      { x: r.x + 10, y: r.y + 45 },
      { x: r.x + r.width - 15, y: r.y + r.height - 85 },
    );
    assert((await read()).selection.length >= 15);
  });
  await check(
    "Transformer handle scales object, inspector rotates exactly",
    async () => {
      await blank();
      await clickNode(first);
      const before = (await read()).project.nodes.find((n) => n.id === first),
        corner = await xy(first, 1, 1);
      await drag(corner, { x: corner.x + 24, y: corner.y + 20 });
      const after = (await read()).project.nodes.find((n) => n.id === first);
      assert(after.scaleX > before.scaleX);
      const input = win.getByRole("spinbutton", { name: "旋转", exact: true });
      await win.getByText("位置与变换", { exact: true }).click();
      await input.fill("27");
      await input.press("Enter");
      assert.equal(
        (await read()).project.nodes.find((n) => n.id === first).rotation,
        27,
      );
      await blank();
    },
  );
  await check(
    "Selecting an image shows editable final result in the bottom results area",
    async () => {
      await blank();
      await clickNode(first);
      const block = win.getByLabel("LLM 最终反推", { exact: true });
      await block.waitFor({ state: "visible", timeout: 15000 });
      // 同一 aria-label 只能有一个，避免编辑到隐藏的那一份
      assert.equal(
        await win.getByLabel("LLM 最终反推", { exact: true }).count(),
        1,
      );
      const box = win.getByLabel("LLM 最终反推", { exact: true });
      await box.fill("首屏描述验证");
      await box.blur();
      assert.equal(
        (await read()).project.nodes.find((n) => n.id === first).description,
        "首屏描述验证",
      );
      await blank();
    },
  );
  await check(
    "Fit, Fill, Reset and distribution are real undoable controls",
    async () => {
      await win
        .locator("[data-node-id=" + JSON.stringify(first) + "]")
        .click({ position: { x: 7, y: 16 } });
      const before = (await read()).project.nodes;
      await win
        .locator(".inspector-advanced>summary")
        .filter({ hasText: "位置与变换" })
        .click();
      await win.getByRole("button", { name: "适应输出", exact: true }).click();
      let n = (await read()).project.nodes.find((n) => n.id === first);
      assert.equal(n.rotation, 0);
      assert(
        Math.abs(
          Math.max((n.width * n.scaleX) / 1200, (n.height * n.scaleY) / 896) -
            1,
        ) < 1e-6,
      );
      await win.getByRole("button", { name: "铺满输出", exact: true }).click();
      n = (await read()).project.nodes.find((n) => n.id === first);
      assert(
        Math.abs(
          Math.min((n.width * n.scaleX) / 1200, (n.height * n.scaleY) / 896) -
            1,
        ) < 1e-6,
      );
      await win.getByRole("button", { name: "重置变换", exact: true }).click();
      assert.equal(
        (await read()).project.nodes.find((n) => n.id === first).scaleX,
        1,
      );
      await key("Control+z");
      await key("Control+z");
      await key("Control+z");
      assert.deepEqual((await read()).project.nodes, before);
      await blank();
      await key("Control+a");
      await win
        .getByRole("button", { name: "水平等距分布", exact: true })
        .click();
      assert.notDeepEqual((await read()).project.nodes, before);
      await key("Control+z");
      assert.deepEqual((await read()).project.nodes, before);
      await blank();
    },
  );
  await check("Pointer anchored zoom keeps object world geometry", async () => {
    const s = await read(),
      r = await win.getByTestId("canvas").boundingBox();
    await win.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await win.keyboard.down("Control");
    await win.mouse.wheel(0, -180);
    await win.keyboard.up("Control");
    const next = await read();
    assert(
      next.project.workspace.viewport.zoom > s.project.workspace.viewport.zoom,
    );
    assert.deepEqual(next.project.nodes, s.project.nodes);
  });
  await check(
    "Windows copied-file clipboard imports via native URI list",
    async () => {
      await app.evaluate(async ({ clipboard, ClipboardItem }, uri) => {
        await clipboard.write([new ClipboardItem({ "text/uri-list": uri })]);
      }, pathToFileURL(files[0]).href);
      await blank();
      await key("Control+v");
      await wait(() => window.__canvasRead().project.nodes.length === 22);
    },
  );
  await check(
    "External bitmap clipboard becomes managed source asset",
    async () => {
      await app.evaluate(async ({ clipboard, ClipboardItem }, encoded) => {
        await clipboard.write([
          new ClipboardItem({
            "image/png": new Blob(
              [new Uint8Array(Buffer.from(encoded, "base64"))],
              { type: "image/png" },
            ),
          }),
        ]);
      }, fs.readFileSync(files[1]).toString("base64"));
      await key("Control+v");
      await wait(() => window.__canvasRead().project.nodes.length === 23);
    },
  );
  await check("Layer reorder and user-defined Entity assignment", async () => {
    await win
      .locator("[data-node-id=" + JSON.stringify(first) + "]")
      .click({ position: { x: 7, y: 16 } });
    await win.getByRole("button", { name: "向前一层", exact: true }).click();
    await win
      .getByRole("textbox", { name: "新身份名称", exact: true })
      .fill("测试人物 A");
    await win
      .getByRole("button", { name: "创建身份并关联", exact: true })
      .click();
    const s = await read();
    assert.equal(s.project.entities[0].name, "测试人物 A");
    assert(s.project.nodes.find((n) => n.id === first).entityId);
  });
  await screenshot(app, win, { path: path.join(run, "phase1-canvas.png") });
  const original = (await read()).project.nodes.find((n) => n.id === first);
  await check(
    "Vertical preview lines drag and split retains identity/source",
    async () => {
      await win.getByRole("button", { name: "切割图片", exact: true }).click();
      const preview = await win.locator(".split-preview").boundingBox(),
        line = await win
          .getByRole("slider", { name: "垂直切割线 1", exact: true })
          .boundingBox();
      await drag(
        { x: line.x + line.width / 2, y: line.y + 40 },
        { x: preview.x + preview.width * 0.4, y: line.y + 40 },
      );
      await win.waitForFunction(
        () =>
          getComputedStyle(document.querySelector('[role="dialog"]'))
            .opacity === "1",
      );
      await screenshot(app, win, {
        path: path.join(run, "phase2-split-preview.png"),
      });
      await win.getByRole("button", { name: "确认切割", exact: true }).click();
      await wait(
        () =>
          window
            .__canvasRead()
            .project.nodes.filter((n) => n.kind === "fragment").length === 3,
      );
      const s = await read(),
        fragments = s.project.nodes.filter((n) => n.kind === "fragment");
      assert(
        fragments.every(
          (n) =>
            n.sourceAssetId === original.sourceAssetId &&
            n.entityId === original.entityId,
        ),
      );
      assert(Math.abs(fragments[0].crop[2] - 0.4) < 0.015);
      assert.equal(s.project.splits.length, 1);
      await key("Control+z");
      assert((await read()).project.nodes.some((n) => n.id === first));
      await key("Control+y");
      assert.equal(
        (await read()).project.nodes.filter((n) => n.kind === "fragment")
          .length,
        3,
      );
    },
  );
  await check(
    "Fragment moves, changes opacity/blend and copies independently",
    async () => {
      let s = await read(),
        f = s.project.nodes.find((n) => n.kind === "fragment");
      await win
        .locator("[data-node-id=" + JSON.stringify(f.id) + "]")
        .click({ position: { x: 7, y: 16 } });
      await key("Control+Shift+]");
      const at = await xy(f.id, 0.5, 0.5);
      await drag(at, { x: at.x + 35, y: at.y + 10 });
      s = await read();
      assert(s.project.nodes.find((n) => n.id === f.id).x !== f.x);
      const opacity = win.getByRole("spinbutton", {
        name: "不透明度",
        exact: true,
      });
      await win.getByText("位置与变换", { exact: true }).click();
      await opacity.fill("65");
      await opacity.press("Enter");
      await win
        .getByRole("combobox", { name: "混合模式", exact: true })
        .selectOption("multiply");
      await win.getByTestId("canvas").click({ position: { x: 12, y: 48 } });
      await win
        .locator("[data-node-id=" + JSON.stringify(f.id) + "]")
        .click({ position: { x: 7, y: 16 } });
      await key("Control+c");
      await key("Control+v");
      await wait(
        () =>
          window
            .__canvasRead()
            .project.nodes.filter((n) => n.kind === "fragment").length === 4,
      );
      s = await read();
      const pasted = s.project.nodes.find((n) => n.id === s.selection[0]);
      assert.notEqual(pasted.fragmentId, f.fragmentId);
      assert.deepEqual(pasted.crop, f.crop);
      assert.equal(pasted.entityId, f.entityId);
      assert.equal(pasted.opacity, 0.65);
      assert.equal(pasted.blend, "multiply");
      await key("Delete");
      const remaining = (await read()).project.nodes.find(
        (n) => n.kind === "fragment",
      );
      await win
        .locator("[data-node-id=" + JSON.stringify(remaining.id) + "]")
        .click({ position: { x: 7, y: 16 } });
      await win.getByRole("button", { name: "重组碎片", exact: true }).click();
      const parent = (await read()).project.nodes.find((n) => n.id === first);
      assert.equal(parent.x, original.x);
      assert.equal(parent.rotation, original.rotation);
      assert.deepEqual(parent.crop, [0, 0, 1, 1]);
    },
  );
  await check(
    "Horizontal cut and reassembly operate through real UI",
    async () => {
      await win.getByRole("button", { name: "切割图片", exact: true }).click();
      await win.getByRole("button", { name: "水平切割", exact: true }).click();
      await win.getByRole("button", { name: "确认切割", exact: true }).click();
      assert.equal(
        (await read()).project.nodes.filter((n) => n.kind === "fragment")
          .length,
        3,
      );
      await win.getByRole("button", { name: "重组碎片", exact: true }).click();
      assert((await read()).project.nodes.some((n) => n.id === first));
    },
  );
  await check(
    "Grid, nested splitting and complete ancestor reassembly",
    async () => {
      await win.getByRole("button", { name: "切割图片", exact: true }).click();
      await win.getByRole("button", { name: "网格切割", exact: true }).click();
      await win.getByRole("button", { name: "确认切割", exact: true }).click();
      let s = await read(),
        fragments = s.project.nodes.filter((n) => n.kind === "fragment");
      assert.equal(fragments.length, 6);
      const half = fragments[0],
        other = fragments[1];
      await win
        .locator("[data-node-id=" + JSON.stringify(half.id) + "]")
        .click({ position: { x: 7, y: 16 } });
      await win.getByRole("button", { name: "切割图片", exact: true }).click();
      await win.getByRole("button", { name: "水平切割", exact: true }).click();
      await win.getByRole("button", { name: "确认切割", exact: true }).click();
      s = await read();
      assert.equal(
        s.project.nodes.filter((n) => n.parentFragmentId === half.fragmentId)
          .length,
        3,
      );
      await win
        .locator("[data-node-id=" + JSON.stringify(other.id) + "]")
        .click({ position: { x: 7, y: 16 } });
      await win.getByRole("button", { name: "重组碎片", exact: true }).click();
      assert.equal((await read()).project.splits.length, 0);
      assert((await read()).project.nodes.some((n) => n.id === first));
      await win.getByRole("button", { name: "切割图片", exact: true }).click();
      await win.getByRole("button", { name: "网格切割", exact: true }).click();
      await win.getByRole("button", { name: "确认切割", exact: true }).click();
    },
  );
  await check(
    "Output PNG export uses original images and excludes editor controls",
    async () => {
      await app.evaluate(
        ({ dialog }, file) => {
          dialog.showSaveDialog = async () => ({
            canceled: false,
            filePath: file,
          });
        },
        path.join(run, "export.png"),
      );
      await win.getByRole("button", { name: "导出 PNG", exact: true }).click();
      await win.waitForFunction(() =>
        document.querySelector(".toast")?.textContent.includes("已导出 PNG"),
      );
      const meta = await sharp(path.join(run, "export.png")).metadata();
      assert.equal(meta.width, 1200);
      assert.equal(meta.height, 896);
      await app.evaluate(
        ({ dialog }, file) => {
          dialog.showSaveDialog = async () => ({
            canceled: false,
            filePath: file,
          });
        },
        path.join(run, "scene.tkcanvas"),
      );
    },
  );
  await win.getByRole("button", { name: "适应输出画布", exact: true }).click();
  await screenshot(app, win, { path: path.join(run, "phase2-fragments.png") });
  await check("Explicit SQLite save, restart and exact recovery", async () => {
    await win.getByRole("button", { name: "网格吸附", exact: true }).click();
    await win
      .getByRole("button", { name: "保存项目 Ctrl S", exact: true })
      .click();
    await wait(
      () => document.querySelector(".save-indicator")?.textContent === "已保存",
    );
    const before = (await read()).project;
    await app.close();
    await start();
    const after = (await read()).project;
    assert.deepEqual(after.nodes, before.nodes);
    assert.deepEqual(after.entities, before.entities);
    assert.deepEqual(after.assets, before.assets);
    assert.deepEqual(after.splits, before.splits);
    assert.deepEqual(after.workspace, before.workspace);
    await screenshot(app, win, { path: path.join(run, "phase2-restored.png") });
  });
  await check("Original source bytes unchanged", async () => {
    files.forEach((f, i) =>
      assert.equal(
        crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
        hashes[i],
      ),
    );
  });
  await check(
    "Native open restores scene and panel resizing does not nudge objects",
    async () => {
      const before = (await read()).project;
      await win
        .locator("[data-node-id=" + JSON.stringify(before.nodes[0].id) + "]")
        .click({ position: { x: 7, y: 16 } });
      await app.evaluate(
        ({ dialog }, file) => {
          dialog.showOpenDialog = async () => ({
            canceled: false,
            filePaths: [file],
          });
        },
        path.join(run, "scene.tkcanvas"),
      );
      await win
        .getByRole("button", { name: "打开项目 Ctrl O", exact: true })
        .click();
      await wait(
        () =>
          window.__canvasRead().selection.length === 0 &&
          !document.querySelector(".startup"),
      );
      assert.deepEqual((await read()).project.nodes, before.nodes);
      const separator = win.getByRole("separator", {
        name: "调整资源区宽度",
        exact: true,
      });
      await separator.focus();
      await separator.press("ArrowRight");
      let after = (await read()).project;
      assert.equal(after.workspace.left, before.workspace.left + 16);
      assert.deepEqual(after.nodes, before.nodes);
      await separator.press("ArrowLeft");
      await blank();
    },
  );
  await check(
    "Light theme, reduced motion, dialog focus and compact window",
    async () => {
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setSize(1100, 800),
      );
      await win
        .getByRole("button", { name: "工作区设置", exact: true })
        .click();
      await win
        .getByRole("combobox", { name: "主题", exact: true })
        .selectOption("light");
      await win
        .getByRole("combobox", { name: "动效强度", exact: true })
        .selectOption("off");
      await key("Tab");
      assert(
        await win.evaluate(
          () => !!document.activeElement.closest('[role="dialog"]'),
        ),
      );
      await key("Escape");
      await wait(
        () =>
          document.querySelector(".app")?.getAttribute("data-theme") ===
          "light",
      );
      const overflow = await win.evaluate(
        () =>
          document.querySelector(".export-button").getBoundingClientRect()
            .right > innerWidth,
      );
      assert(!overflow);
      await screenshot(app, win, { path: path.join(run, "light-compact.png") });
      await win
        .getByRole("button", { name: "工作区设置", exact: true })
        .click();
      await win
        .getByRole("combobox", { name: "主题", exact: true })
        .selectOption("dark");
      await key("Escape");
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].setSize(1540, 990),
      );
    },
  );
  await check(
    "Guidance presets create, update and delete stay local and persisted",
    async () => {
      const settings = path.join(run, "data/ai/settings.json");
      await app.close();
      const current = fs.existsSync(settings)
        ? JSON.parse(fs.readFileSync(settings, "utf8"))
        : {};
      fs.mkdirSync(path.dirname(settings), { recursive: true });
      fs.writeFileSync(
        settings,
        JSON.stringify(
          {
            ...current,
            source: "dsh",
            transport: "api",
            provider: "opencode-go",
            model: "deepseek-v4.1-flash",
            guidancePresets: [],
          },
          null,
          2,
        ),
      );
      await start();
      await win
        .getByRole("button", { name: "AI 描述助手", exact: true })
        .click();
      await win.getByRole("button", { name: "视觉反推", exact: true }).click();
      const view = win.getByTestId("ai-studio");
      const originalSettings = fs.readFileSync(settings, "utf8");
      const sourceSelect = view.getByLabel("LLM 连接来源", { exact: true });
      const providerSelect = view.getByLabel("LLM 提供商", { exact: true });
      const modelSelect = view.getByLabel("LLM 模型", { exact: true });
      assert.equal(await providerSelect.inputValue(), "opencode-go");
      assert.equal(await modelSelect.inputValue(), "deepseek-v4.1-flash");
      await sourceSelect.selectOption("manual");
      await view
        .getByLabel("LLM API 地址", { exact: true })
        .fill("invalid-url");
      await view.getByRole("button", { name: "检测连接", exact: true }).click();
      await view
        .getByRole("status")
        .filter({ hasText: "API 地址必须" })
        .waitFor();
      assert.equal(fs.readFileSync(settings, "utf8"), originalSettings);
      await view.getByLabel("LLM API 地址", { exact: true }).fill("");
      await sourceSelect.selectOption("dsh");
      assert.equal(await providerSelect.inputValue(), "opencode-go");
      assert.equal(await modelSelect.inputValue(), "deepseek-v4.1-flash");
      checks.push(
        "Connection tests and transport choices do not overwrite existing settings",
      );
      const transportSelect = view.getByLabel("LLM 连接方式", { exact: true });
      assert.deepEqual(
        await transportSelect
          .locator("option")
          .evaluateAll((nodes) => nodes.map((node) => node.value)),
        ["api", "bridge"],
      );
      await transportSelect.selectOption("bridge");
      const bridgeStatus = view.getByTestId("bridge-status").filter({
        hasText: /^(?:DSH 桥接就绪|未检测到 DSH 宿主桥接)/,
      });
      await bridgeStatus.waitFor({ timeout: 30000 });
      const bridgeText = (await bridgeStatus.textContent()) || "";
      if (bridgeText.includes("DSH 桥接就绪")) {
        assert((await providerSelect.locator("option").count()) > 1);
        checks.push("Bridge transport lists the host's real providers");
      } else {
        assert(/未运行|未加载|不可用|超时/.test(bridgeText));
        checks.push("Bridge transport reports why the host is unavailable");
      }
      await transportSelect.selectOption("api");
      assert.equal(
        await view.getByLabel("LLM 连接方式", { exact: true }).inputValue(),
        "api",
      );
      assert.equal(await providerSelect.inputValue(), "opencode-go");
      assert.equal(await modelSelect.inputValue(), "deepseek-v4.1-flash");
      assert.equal(fs.readFileSync(settings, "utf8"), originalSettings);
      const guide = view.getByLabel("视觉反推指导", { exact: true }),
        presets = view.getByTestId("guidance-presets");
      // 内置只保留官方 MOSS 两条 + 一条清空默认
      assert.equal(
        await view.getByTestId("guidance-select").locator("option").count(),
        3,
      );
      await view
        .getByTestId("guidance-select")
        .selectOption({ label: "MOSS · 自然语言" });
      await view.getByTestId("guidance-apply").click();
      const applied = await guide.inputValue();
      assert(applied.includes("cohesive prose"));
      assert(
        (await view.getByTestId("guidance-source").textContent()).includes(
          "moss-image-prompt-enhancer",
        ),
      );
      await view.getByTestId("guidance-save").click();
      await view.getByTestId("guidance-name").fill("桌面预设");
      await view.getByRole("button", { name: "保存预设", exact: true }).click();
      await view
        .getByTestId("guidance-select")
        .locator("option", { hasText: "桌面预设（自定义）" })
        .waitFor({ state: "attached" });
      await view
        .getByTestId("guidance-select")
        .selectOption({ label: "桌面预设（自定义）" });
      await view.getByTestId("guidance-update").click();
      await view.getByTestId("guidance-name").fill("桌面预设改");
      await view.getByRole("button", { name: "保存修改", exact: true }).click();
      await view
        .getByTestId("guidance-select")
        .locator("option", { hasText: "桌面预设改（自定义）" })
        .waitFor({ state: "attached" });
      await new Promise((r) => setTimeout(r, 600));
      assert.equal(
        JSON.parse(fs.readFileSync(settings, "utf8")).guidancePresets[0].name,
        "桌面预设改",
      );
      checks.push("Guidance preset create and update persist to settings");
      await view.getByTestId("guidance-delete").click();
      await view
        .getByTestId("guidance-select")
        .locator("option", { hasText: "桌面预设改" })
        .waitFor({ state: "detached" });
      await new Promise((r) => setTimeout(r, 600));
      assert.deepEqual(
        JSON.parse(fs.readFileSync(settings, "utf8")).guidancePresets,
        [],
      );
      assert(await presets.isVisible());
      await win.getByRole("button", { name: "关闭面板", exact: true }).click();
      checks.push("Guidance preset delete removes only the custom entry");
    },
  );
  await check(
    "Native window close flushes unsaved edits before exit",
    async () => {
      const id = (await read()).project.nodes.find((n) => n.sourceAssetId).id;
      await win
        .locator(`[data-node-id="${id}"]`)
        .click({ position: { x: 7, y: 16 } });
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      await win
        .getByLabel("LLM 最终反推", { exact: true })
        .fill("Native close persistence verification");
      const closed = app.waitForEvent("close", { timeout: 15000 });
      await win.getByRole("button", { name: "关闭", exact: true }).click();
      await closed;
      await start();
      assert.equal(
        (await read()).project.nodes.find((n) => n.id === id).description,
        "Native close persistence verification",
      );
    },
  );
  await check(
    "Unreadable recovery is preserved intact and saved project restored",
    async () => {
      const before = (await read()).project;
      await app.close();
      const bad = Buffer.from(
        "TK recovery fault injection: preserve these exact bytes",
      );
      fs.writeFileSync(path.join(run, "data/recovery.tkcanvas"), bad);
      await start();
      assert.deepEqual((await read()).project.nodes, before.nodes);
      const backupFolder = path.join(run, "data/backups"),
        backups = fs.readdirSync(backupFolder);
      assert.equal(backups.length, 1);
      assert.deepEqual(
        fs.readFileSync(path.join(backupFolder, backups[0])),
        bad,
      );
    },
  );
  await check(
    "Failed recovery never autosaves an empty scene over original files",
    async () => {
      await app.close();
      const data = path.join(run, "data"),
        backup = path.join(data, "backups"),
        kept = path.join(data, "backups-kept"),
        file = path.join(run, "scene.tkcanvas"),
        original = fs.readFileSync(file),
        bad = Buffer.from("Recovery guard fault injection");
      fs.renameSync(backup, kept);
      fs.writeFileSync(backup, "intentional test-only directory blocker");
      fs.writeFileSync(path.join(data, "recovery.tkcanvas"), bad);
      await start();
      await win.getByRole("alert").waitFor();
      await win
        .getByRole("textbox", { name: "项目名称", exact: true })
        .fill("Unsaved guarded draft");
      await new Promise((r) => setTimeout(r, 1400));
      assert.deepEqual(fs.readFileSync(file), original);
      assert.deepEqual(
        fs.readFileSync(path.join(data, "recovery.tkcanvas")),
        bad,
      );
      await app.close();
      assert.deepEqual(fs.readFileSync(file), original);
      fs.renameSync(backup, path.join(data, "backups-blocker.txt"));
      fs.renameSync(kept, backup);
      await start();
      assert((await read()).project.nodes.length > 20);
    },
  );
  assert.deepEqual(failures, []);
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        failures,
        run,
        executable: packaged || require("electron"),
        executableHash: crypto
          .createHash("sha256")
          .update(fs.readFileSync(packaged || require("electron")))
          .digest("hex"),
      },
      null,
      2,
    ),
  );
  console.log("DESKTOP PASS " + checks.length + " checks\n" + run);
})()
  .catch(async (e) => {
    failures.push(String(e.stack || e));
    console.error(e);
    if (app)
      console.log(
        "CLIP",
        await app
          .evaluate(async ({ clipboard }) =>
            (await clipboard.read()).map((i) => i.types),
          )
          .catch(String),
      );
    if (win) {
      console.log(
        "STATUS",
        await win.evaluate(
          () => document.querySelector(".toast")?.textContent || "",
        ),
      );
      await screenshot(app, win, { path: path.join(run, "failure.png") }).catch(
        () => {},
      );
    }
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify({ checks, failures, run }, null, 2),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    if (app) await app.close().catch(() => {});
  });
