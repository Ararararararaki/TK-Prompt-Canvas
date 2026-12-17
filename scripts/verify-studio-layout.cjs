const capture = require("./test-capture.cjs");
const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");

const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const run = fs.mkdtempSync(path.join(root, "test-results", "stage-cards-"));
const data = path.join(run, "data");
fs.mkdirSync(data);
const exe = process.env.TK_CANVAS_TEST_EXE;

let app, win;
const errors = [];
const read = () => win.evaluate(() => window.__canvasRead().project);
const button = (name) => win.getByRole("button", { name, exact: true });
const click = async (name) => button(name).first().click({ timeout: 8000 });
const shot = (name) =>
  capture(app, win, { path: path.join(run, name + ".png") });
const label = (name) => win.getByLabel(name, { exact: true });
const size = (width, height) =>
  app.evaluate(
    ({ BrowserWindow }, size) =>
      BrowserWindow.getAllWindows()[0].setContentSize(...size),
    [width, height],
  );
async function start() {
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({
    executablePath: exe,
    args: [
      ...(exe ? [] : [root]),
      "--tk-e2e",
      "--disable-background-timer-throttling",
      "--disable-renderer-backgrounding",
    ],
    env,
  });
  win = await app.firstWindow();
  win.setDefaultTimeout(10000);
  win.on("pageerror", (e) => errors.push(String(e)));
  await win.waitForFunction(() => window.__canvasRead?.().ready, null, {
    timeout: 120000,
  });
  assert(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every(
        (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
      ),
    ),
  );
  await size(1366, 768);
  await win.locator(".puzzle-stage").waitFor();
}
async function close() {
  const end = app.waitForEvent("close");
  await click("关闭");
  await end;
  app = null;
}

async function drawers() {
  const side = win.locator(".side-container"),
    dock = win.locator(".puzzle-dock-body");
  const dimensions = async (el, axis) =>
    Math.round((await el.boundingBox())[axis]);
  const settle = async () => {
    await win.waitForTimeout(260);
    await win.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          .filter((a) => a instanceof CSSTransition)
          .map((a) => a.finished.catch(() => {})),
      ),
    );
  };
  const grip = (axis) => win.locator(".drawer-" + axis);
  async function drag(axis, delta) {
    await settle();
    const el = grip(axis),
      r = await el.boundingBox();
    const x = r.x + r.width / 2,
      y = r.y + r.height / 2;
    assert.equal(axis === "x" ? r.width : r.height, 6);
    await win.mouse.move(x, y);
    await win.mouse.down();
    await win.mouse.move(
      x + (axis === "x" ? delta : 0),
      y - (axis === "y" ? delta : 0),
      { steps: 5 },
    );
    await win.waitForTimeout(120);
    const guide = await el.evaluate(
      (e) =>
        getComputedStyle(e, "::before")[
          e.classList.contains("drawer-x") ? "width" : "height"
        ],
    );
    assert.equal(guide, "2px");
    await win.mouse.up();
    await settle();
  }
  const files = [];
  for (let i = 0; i < 24; i++) {
    const file = path.join(run, "image-" + i + ".png");
    await require("sharp")(path.join(root, "build/icon.svg"))
      .resize(170 + i, 240)
      .png()
      .toFile(file);
    files.push(file);
  }
  await app.evaluate(({ dialog }, filePaths) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
  }, files);
  await click("导入本地图片");
  await win.locator(".asset-virtual>.asset").first().waitFor();
  const cols = async (selector) =>
    win
      .locator(selector)
      .evaluate(
        (el) => getComputedStyle(el).gridTemplateColumns.split(" ").length,
      );
  const before = await cols(".asset-virtual");
  await click("素材库");
  await settle();
  async function single() {
    const result = await win
      .locator(".puzzle-dock-nodes-grid")
      .evaluate((grid) => {
        const cells = [...grid.querySelectorAll(".material-tile")];
        const a = cells[0].getBoundingClientRect(),
          b = grid.getBoundingClientRect();
        return {
          height: a.height,
          gap: b.bottom - a.bottom,
          rows: new Set(
            cells
              .filter((c) => c.getBoundingClientRect().top < b.bottom)
              .map((c) => c.offsetTop),
          ).size,
        };
      });
    console.log("single", result);
    assert(result.rows === 1 && Math.abs(result.gap) < 2);
  }
  await single();
  await shot("single");
  for (const value of ["72", "136", "92"]) {
    await click("素材库筛选与添加方式");
    await label("素材卡大小").selectOption(value);
    await win.keyboard.press("Escape");
    await settle();
    await single();
  }
  const bottomBefore = await cols(".puzzle-dock-nodes-grid");
  await drag("x", 150);
  assert.equal(await dimensions(side, "width"), 446);
  const after = await cols(".asset-virtual");
  const bottomAfter = await cols(".puzzle-dock-nodes-grid");
  console.log(
    "left grid",
    before,
    after,
    "bottom grid",
    bottomBefore,
    bottomAfter,
  );
  assert(after > before && bottomAfter < bottomBefore);
  const asset = win.locator(".asset-virtual>.asset").first();
  await asset.hover();
  await asset.locator(".asset-puzzle-pill.primary").click();
  await win.locator(".puzzle-hero-frame img").first().waitFor();
  await drag("y", 100);
  console.log("dock", await dimensions(dock, "height"));
  assert.equal(await dimensions(dock, "height"), 258);
  await shot("dragged");
  await drag("x", -320);
  assert.equal((await read()).workspace.left, 0);
  await click("切换左侧资源区");
  await settle();
  assert.equal(await dimensions(side, "width"), 446);
  await grip("x").dblclick();
  await settle();
  assert.equal(await dimensions(side, "width"), 296);
  await drag("y", -196);
  await dock.waitFor({ state: "detached" });
  await click("素材库");
  await settle();
  assert.equal(await dimensions(dock, "height"), 258);
  await grip("y").dblclick();
  await settle();
  assert.equal(await dimensions(dock, "height"), 158);
  console.log("PASS both thresholds, remembered sizes and double-click");
  await size(1000, 700);
  await drag("y", 380);
  await drag("x", 250);
  assert.equal(await dimensions(side, "width"), 500);
  await click("方案更多操作");
  await click("跳到最终提示词");
  await win.waitForFunction(() =>
    document.activeElement?.classList.contains("studio-output"),
  );
  await settle();
  await shot("narrow-drawers");
  assert(
    await win
      .locator(".puzzle-track-head")
      .evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.clientHeight <= 34,
      ),
  );
  const metrics = await win.evaluate(() => {
    const rect = (s) => document.querySelector(s).getBoundingClientRect();
    const stage = rect(".puzzle-stage"),
      hero = rect(".puzzle-hero-frame"),
      main = rect(".puzzle-main-grid"),
      output = rect(".studio-output"),
      body = rect(".puzzle-dock-body");
    const buttons = [
      ...document.querySelectorAll(".puzzle-foot-btns button"),
    ].map((b) => b.getBoundingClientRect());
    return {
      body: body.height,
      stage: stage.height,
      hero: hero.height,
      output: output.height,
      buttons: buttons.every(
        (r) =>
          r.left >= main.left &&
          r.right <= main.right &&
          r.bottom <= main.bottom + 1 &&
          r.top >= main.top - 1,
      ),
    };
  });
  console.log(metrics);
  assert(
    metrics.buttons &&
      metrics.hero >= 90 &&
      metrics.output >= 86 &&
      metrics.output < 110 &&
      metrics.body <= metrics.stage - 284,
  );
  await drag("y", -64);
  const height = await dimensions(dock, "height");
  await close();
  await start();
  await settle();
  assert.equal(await dimensions(win.locator(".side-container"), "width"), 500);
  assert.equal(
    await dimensions(win.locator(".puzzle-dock-body"), "height"),
    height,
  );
  await close();
  assert.deepEqual(errors, []);
  console.log("PASS narrow layout, resize from cap and restart");
}
async function historyCheck() {
  const name = "剪贴板-1797400000000-abc123.png";
  const file = path.join(run, name);
  await require("sharp")(path.join(root, "build/icon.svg"))
    .resize(220, 260)
    .png()
    .toFile(file);
  await app.evaluate(
    ({ dialog }, filePaths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths });
    },
    [file],
  );
  await click("导入本地图片");
  await win.locator(".asset-virtual>.asset").first().waitFor();
  await label("搜索资源").fill("no-such-asset");
  await win.getByText("当前筛选无匹配项").first().waitFor();
  await shot("empty-filter");
  await click("清除筛选");
  assert.equal(await label("搜索资源").inputValue(), "");
  await win.locator(".asset-virtual>.asset").first().waitFor();
  const open = () => win.locator("[data-history-trigger]").click();
  await open();
  const cards = win.locator(".history-grid .puzzle-film-item");
  const blank = cards.filter({ hasText: "空白创作 #1" });
  const image = cards.filter({ hasText: "剪贴板 #" });
  await blank.waitFor();
  await image.waitFor();
  assert((await image.getAttribute("title")).includes(name));
  assert.equal(
    (await blank.boundingBox()).height,
    (await image.boundingBox()).height,
  );
  await win
    .locator(".stage-history")
    .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await win.waitForTimeout(350);
  await shot("history");
  const alias = await image.locator("strong").innerText();
  for (const q of [name, alias]) {
    await label("搜索主图").fill(q);
    assert.equal(await cards.count(), 1);
  }
  const sort = label("历史排序与定位");
  await sort.selectOption("recent");
  await sort.selectOption("locate");
  assert.equal(await sort.inputValue(), "recent");
  assert.equal(await label("搜索主图").inputValue(), "");
  await click("只显示缩略图，一屏看更多张");
  assert(await blank.locator("strong").isVisible());
  await click("关闭主图历史");
  await open();
  await click("切回标准缩略图");
  await blank.click();
  await open();
  await win.locator(".stage-history").press("Escape");
  await close();
  assert.deepEqual(errors, []);
  console.log(
    "PASS filter reset, history aliases, blank, sort, locate, density, close and reopen",
  );
}
async function main() {
  console.log(run);
  if (process.env.TK_ILLUSTRATIONS) {
    const src = process.env.TK_ILLUSTRATIONS;
    const dst = path.join(data, "library", "safebooru-v1");
    fs.mkdirSync(dst, { recursive: true });
    const items = JSON.parse(
      fs.readFileSync(path.join(src, "catalog.json"), "utf8"),
    );
    fs.copyFileSync(
      path.join(src, "catalog.json"),
      path.join(dst, "catalog.json"),
    );
    for (const r of items) {
      assert(
        /^\d+$/.test(String(r.id)) && ["png", "jpeg", "webp"].includes(r.ext),
      );
      const name = r.id + "." + r.ext;
      fs.copyFileSync(path.join(src, name), path.join(dst, name));
    }
  }
  await start();
  await click("空白创作");
  if (process.env.TK_ILLUSTRATIONS) {
    const shelf = win.locator(".illustration-shelf");
    const tile = shelf.locator(".material-tile").first();
    const cat = (name) =>
      shelf.getByRole("button", { name, exact: true }).click();
    await win.getByRole("tab", { name: /分类素材/ }).click();
    await tile.waitFor();
    console.log("cards", await shelf.locator(".material-tile").count());
    await win.waitForFunction(
      () => document.querySelector(".illustration-shelf img")?.naturalWidth > 0,
    );
    await win.waitForTimeout(800);
    await win.waitForFunction(
      () =>
        document
          .querySelector(".illustration-shelf .material-tile")
          ?.getBoundingClientRect().height > 50,
    );
    await win.waitForFunction(
      () =>
        Array.from(
          document.querySelectorAll(".illustration-shelf .material-tile img"),
        )
          .slice(0, 9)
          .every((img) => img.naturalWidth > 0),
      null,
      { timeout: 30000 },
    );
    await win.waitForTimeout(900);
    await shot("shelf");
    await label("搜索分类素材").fill("zero-match");
    await cat("没有匹配项 · 清除筛选");
    for (const [category, keyword, slot] of [
      ["表情", "微笑", "expression"],
      ["服装", "kimono", "clothes"],
      ["背景", "forest", "background"],
    ]) {
      await cat(category);
      await label("搜索分类素材").fill(keyword);
      await tile.click();
      await label("分类提示词").waitFor();
      const tags = await label("分类提示词").inputValue();
      assert(
        tags && !/hair|eyes? color|1girl|1boy|solo|breasts|skin/.test(tags),
      );
      await win.waitForFunction(
        () =>
          document.querySelector(".illustration-detail img")?.naturalWidth > 0,
      );
      await shot(slot);
      await click("只留主题词");
      assert.equal(await label("分类提示词").inputValue(), tags.split(", ")[0]);
      await click("恢复标签");
      assert.equal(await label("分类提示词").inputValue(), tags);
      if (slot === "expression") {
        await click("存入个人库");
        await win.getByRole("tab", { name: /个人库 1/ }).waitFor();
      }
      await click("加入" + category);
      const p = await read();
      const g = p.promptGraph;
      const n = g.nodes.find(
        (n) => n.source?.kind === "text" && n.source.text === tags,
      );
      assert(n && n.coverAssetId && !n.useCoverAsInput);
      assert(g.edges.some((e) => e.from === n.id && e.slot === slot));
      await label("搜索分类素材").fill("");
    }
    assert.equal((await read()).assets.length, 3);
    await win.waitForTimeout(700);
    await shot("attached");
    await cat("动作");
    await tile.hover();
    await tile.locator(".tile-actions button").click();
    await cat("光影");
    const startBox = await tile.boundingBox();
    const target = await win
      .locator('.stage-lane[data-zone-label="light"]')
      .first()
      .boundingBox();
    await win.mouse.move(startBox.x + 25, startBox.y + 35);
    await win.mouse.down();
    await win.mouse.move(target.x + 12, target.y + 12, { steps: 5 });
    await win.mouse.up();
    await win.waitForFunction(() =>
      window
        .__canvasRead()
        .project.promptGraph.edges.some((e) => e.slot === "light"),
    );
    await cat("构图");
    await tile.click();
    await click("只留主题词");
    const mainWord = await label("分类提示词").inputValue();
    await click("加入构图");
    const graph = (await read()).promptGraph;
    assert(
      graph.nodes.some(
        (n) =>
          n.source?.text === mainWord && n.coverAssetId && !n.useCoverAsInput,
      ),
    );
    assert(graph.edges.some((e) => e.slot === "action"));
    assert.equal((await read()).assets.length, 6);
    await close();
    await start();
    await win.locator(".illustration-shelf").waitFor();
    assert.equal((await read()).assets.length, 6);
    await close();
    assert.deepEqual(errors, []);
    console.log("PASS scoped text-only cards with real images and restart");
    return;
  }
  if (process.env.TK_RELEASE_NOTES) {
    const openNotes = () => win.locator(".release-trigger").click();
    const unread = () => win.locator(".release-unread").count();
    assert.equal(await unread(), 1);
    await openNotes();
    assert.equal(await unread(), 0);
    const rows = win.locator(".release-list details");
    assert((await rows.count()) >= 2);
    assert((await rows.first().innerText()).includes("当前版本"));
    await rows.nth(1).locator("summary").click();
    assert(await rows.nth(1).locator("li").first().isVisible());
    await shot("release-notes");
    await win.keyboard.press("Escape");
    await win.locator(".release-notes").waitFor({ state: "hidden" });
    for (const mode of ["节点连线", "场景排版", "拼图工作台"]) {
      await click(mode);
      await openNotes();
      assert.equal(await win.locator(".release-list details[open]").count(), 1);
      await click("关闭更新日志");
    }
    await close();
    await start();
    assert.equal(await unread(), 0);
    await openNotes();
    await click("关闭更新日志");
    await close();
    assert.deepEqual(errors, []);
    console.log(
      "PASS release notes, mode switching, Escape and read status across restart",
    );
    return;
  }
  if (process.env.TK_HISTORY) return historyCheck();
  if (process.env.TK_DRAWERS) return drawers();
  await win.waitForTimeout(450);
  console.log(await win.locator(".puzzle-main-grid").boundingBox());
  if (process.env.TK_LAYOUT_METRICS) {
    const measure = () =>
      win.evaluate(() => {
        const grid = document
          .querySelector(".puzzle-main-grid")
          .getBoundingClientRect();
        const borders = [...document.querySelectorAll(".app *")].filter(
          (el) => {
            const r = el.getBoundingClientRect(),
              style = getComputedStyle(el);
            if (
              !r.width ||
              !r.height ||
              r.top >= innerHeight ||
              r.left >= innerWidth ||
              r.bottom <= 0 ||
              r.right <= 0 ||
              !el.checkVisibility({
                opacityProperty: true,
                visibilityProperty: true,
              })
            )
              return false;
            return ["Top", "Right", "Bottom", "Left"].some((side) => {
              const color = style["border" + side + "Color"];
              return (
                parseFloat(style["border" + side + "Width"]) > 0 &&
                !color.endsWith(", 0)")
              );
            });
          },
        );
        return {
          width: grid.width,
          height: grid.height,
          borderedElements: borders.length,
        };
      });
    console.log("default", await measure());
    await click("素材库");
    await win.waitForFunction(() => {
      const d = document.querySelector(".puzzle-dock-body");
      return document.querySelector(".puzzle-dock.is-open")
        ? d?.clientHeight > 145
        : !d;
    });
    console.log("toggle", await measure());
    await close();
    return;
  }
  await shot("main");
  assert.equal((await win.locator(".app>header").boundingBox()).height, 46);
  const hashed = "451c89a9933509396d32a3dd5.png";
  await label("方案组名称").fill(hashed);
  await label("方案组名称").blur();
  assert.match(
    await win.locator(".studio-group-title span").innerText(),
    /^方案 #/,
  );
  assert.equal(
    await win.locator(".studio-group-title").getAttribute("title"),
    hashed,
  );
  await label("方案组名称").fill("自由组合");
  await label("方案组名称").blur();
  assert.equal(await label("方案组名称").inputValue(), "自由组合");
  assert.equal(await label("启用背景").count(), 0);
  assert.equal(await win.locator(".empty-lane").count(), 8);
  const expanded = await win.locator(".puzzle-track-expanded").boundingBox();
  const hero = await win.locator(".puzzle-hero-col").boundingBox();
  console.log(
    "height",
    expanded.height,
    hero.height,
    (await label("编辑结果").boundingBox()).height,
  );
  assert(Math.abs(expanded.height - hero.height) < 3);
  assert((await label("编辑结果").boundingBox()).height > 200);
  await label("搜索资源").fill("no match");
  await shot("empty-results");
  await click("清除筛选");
  assert.equal(await label("搜索资源").inputValue(), "");
  await click("方案更多操作");
  await click("折叠出词区");
  assert(!(await label("编辑结果").isVisible()));
  await click("方案更多操作");
  await click("显示出词区");
  assert((await win.locator(".puzzle-main-grid").boundingBox()).height > 545);
  const settings = () =>
    win.locator(".puzzle-track-head [aria-label=设置]").click();
  await click("素材筛选与显示");
  await click("紧凑小图视图");
  await win.keyboard.press("Escape");
  await label("本次要求").fill("保留位置");
  await click("方案更多操作");
  await click("跳到最终提示词");
  await win.waitForFunction(() =>
    document.activeElement?.classList.contains("studio-output"),
  );
  assert(
    await label("编辑结果").evaluate((el) => el === document.activeElement),
  );
  await label("编辑结果").pressSequentially("studio light, blue sky");
  assert.equal(await label("编辑结果").inputValue(), "studio light, blue sky");
  await label("编辑结果").fill("Long studio prompt, ".repeat(300));
  await shot("long-text");
  await label("编辑结果").fill("studio light, blue sky");
  await click("展开全文");
  assert((await label("编辑结果").boundingBox()).height > 200);
  await click("收起全文");
  await settings();
  await win.locator(".graph-instruction textarea").last().fill("保留构图");
  assert.equal(await label("本次要求").count(), 1);
  assert.equal(await label("编辑结果").count(), 1);
  await win.waitForFunction(
    () => document.querySelector(".inspector-slide").clientWidth >= 330,
  );
  await shot("settings");
  await settings();
  await win.locator(".graph-details").waitFor({ state: "detached" });
  await click("素材库");
  await click("素材库筛选与添加方式");
  await label("素材卡大小").selectOption("136");
  await win.keyboard.press("Escape");
  await click("高度 1 ↕");
  await win.waitForTimeout(300);
  await shot("dock");
  await click("素材库");
  await click("画廊");
  await win.waitForTimeout(1000);
  await shot("gallery");
  if (await win.locator(".gallery-controls .studio-filter").count()) {
    await win.locator(".gallery-controls .studio-filter").click();
    await win.waitForTimeout(300);
    await shot("gallery-filter");
    if (await label("搜索历史").count()) {
      await click("搜索历史");
      await win.locator(".gallery-history-popup").waitFor();
      await win.keyboard.press("Escape");
    }
    await win.keyboard.press("Escape");
  }
  await click("素材");
  await click("工作区设置");
  await label("主题").selectOption("dark");
  await win.keyboard.press("Escape");
  await win.waitForTimeout(280);
  await shot("dark");
  await click("节点连线");
  await click("拼图工作台");
  await close();
  await start();
  assert.equal(await label("本次要求").inputValue(), "保留位置");
  assert.equal(await label("编辑结果").inputValue(), "studio light, blue sky");
  await settings();
  assert.equal(
    await win.locator(".graph-instruction textarea").last().inputValue(),
    "保留构图",
  );
  await click("关闭卡片详情");
  await click("素材库");
  await click("素材库筛选与添加方式");
  assert.equal(await label("素材卡大小").inputValue(), "136");
  await win.keyboard.press("Escape");
  await size(1000, 700);
  await win.waitForTimeout(250);
  await shot("small");
  await click("素材库");
  await click("恢复自动结果");
  assert.equal(await label("编辑结果").inputValue(), "");
  console.log(
    "PASS studio layout, notes, manual text, filters, dock, switch and restart",
  );
  await close();
  assert.deepEqual(errors, []);
}
main().catch(async (e) => {
  console.error(e);
  await shot("failure").catch(() => {});
  await app?.close();
  process.exitCode = 1;
});
