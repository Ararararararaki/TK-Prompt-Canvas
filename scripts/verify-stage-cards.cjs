const capture = require("./test-capture.cjs");
const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const run = fs.mkdtempSync(path.join(root, "test-results", "stage-cards-"));
const data = path.join(run, "data");
fs.mkdirSync(data);
const exe = process.env.TK_CANVAS_TEST_EXE;
const old = process.env.TK_CANVAS_TEST_LEGACY;
let app, win;
const errors = [];
const read = () => win.evaluate(() => window.__canvasRead().project);
const button = (name) => win.getByRole("button", { name, exact: true });
const click = async (name) => button(name).first().click({ timeout: 8000 });
const shot = (name) =>
  capture(app, win, { path: path.join(run, name + ".png") });
const label = (name) => win.getByLabel(name, { exact: true });
const tile = (name) =>
  win.locator(".material-tile").filter({ hasText: name }).first();
const digest = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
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
    args: [...(exe?[]:[root]),"--tk-e2e","--disable-background-timer-throttling","--disable-renderer-backgrounding"],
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
async function main() {
  console.log(run);
  if (old) {
    const orig = digest(old);
    fs.copyFileSync(
      old,
      path.join(data, "recovery.tkcanvas"),
      fs.constants.COPYFILE_EXCL,
    );
    await start();
    const p = await read();
    console.log(
      "legacy project",
      p.assets.length,
      p.promptGraph.nodes.length,
      p.promptGraph.edges.length,
    );
    assert(p.assets.length && p.promptGraph.nodes.length);
    await win.getByRole("button", { name: /主图历史/ }).click();
    await label("搜索主图").fill("----");
    assert.equal(
      await win.locator(".history-grid .puzzle-film-item").count(),
      0,
    );
    await label("搜索主图").fill("");
    await win.locator(".stage-history").press("Escape");
    const rows = await win
      .locator(".material-tile")
      .evaluateAll((items) =>
        items.map((i) => i.getBoundingClientRect().toJSON()),
      );
    assert(rows.every((r) => r.height >= 60));
    assert(
      rows.every((r, i) =>
        rows.slice(0, i).every((o) => r.x !== o.x || o.bottom <= r.y + 1),
      ),
    );
    await shot("upgraded");
    await click("新建卡片");
    await label("素材卡名称").fill("升级测试");
    await label("素材卡正文").fill("test");
    await click("保存卡片");
    await close();
    const backup = fs.readdirSync(data).find((f) => f.includes(".before-v8-"));
    assert(backup && digest(path.join(data, backup)) === orig);
    await start();
    const next = await read();
    assert.deepEqual(next.promptGraph, p.promptGraph);
    assert.equal(next.assets.length, p.assets.length);
    assert(next.materials.some((m) => m.name === "升级测试"));
    assert.equal(digest(old), orig);
    console.log(
      "PASS upgrade, byte backup, restart and original source integrity",
    );
    await close();
    return;
  }
  const photo = path.join(run, "fixture.png");
  await require("sharp")(path.join(root, "build", "icon.svg"))
    .resize(256, 256)
    .png()
    .toFile(photo);
  await start();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, photo);
  await click("空白创作");
  await click("素材库");
  await click("新建卡片");
  await label("素材卡名称").fill("舞台角色甲");
  await label("素材卡正文").fill("silver hair, violet eyes");
  await click("选择图片");
  await win.locator(".material-cover img").waitFor();
  await win.locator(".card-tags").getByText("角色", { exact: true }).click();
  await shot("editor");
  await click("保存卡片");
  assert.equal((await read()).materials[0].imageInput, false);
  assert.equal((await read()).promptGraph.edges.length, 0);
  const name = "舞台角色甲";
  await tile(name).hover();
  await click("收藏 "+name);
  assert.equal((await read()).materials[0].starred,true);
  await click("收藏 "+name);
  assert.ok(!(await read()).materials[0].starred);
  await tile(name).click();
  await label("素材卡名称").waitFor();
  assert.equal((await read()).promptGraph.edges.length, 0);
  await click("存入个人库");
  await win.locator(".material-editor").waitFor({ state: "detached" });
  await tile(name).hover();
  await click("作为主图 " + name);
  await win.locator(".puzzle-hero-frame img").first().waitFor();
  await tile(name).hover();
  await click("添加 " + name);
  await click("在主图定位 " + name);
  const pin = win.locator(".stage-pins.picking");
  const rect = await pin.boundingBox();
  assert(Math.abs(rect.height - rect.width) < 1);
  const image = await win
    .locator(".puzzle-hero-frame img")
    .first()
    .boundingBox();
  assert(Math.abs(Math.min(image.width, image.height) - rect.width) < 2);
  await pin.click({
    position: { x: rect.width * 0.18, y: rect.height * 0.42 },
  });
  const edge = (await read()).promptGraph.edges.find(
    (e) => e.slot === "character",
  );
  assert(edge.point[0] < 0.21 && edge.replaceTarget === "左侧");
  const toggleActor = () =>
    win.locator(".puzzle-char-chip .graph-input-switch").first();
  const actorEdge = async () =>
    (await read()).promptGraph.edges.find(
      (e) => e.from === edge.from && e.to === edge.to,
    );
  await click("隐藏 角色 " + name);
  assert.equal((await actorEdge()).muted, true);
  assert.equal(await win.locator(".puzzle-char-chip").count(), 1);
  assert.equal(await win.locator(".stage-pins b").count(), 0);
  assert.equal(await win.locator(".puzzle-hero-badge").count(), 0);
  await win.keyboard.press("Control+z");
  await win.locator(".stage-pins b").waitFor();
  assert.equal((await actorEdge()).muted, undefined);
  await toggleActor().click();
  await label("启用角色").first().uncheck();
  assert(
    (await read()).promptGraph.nodes
      .find((n) => n.id === edge.to)
      .mutedSlots.includes("character"),
  );
  await label("启用角色").first().check();
  assert.equal((await actorEdge()).muted, true);
  await click("恢复 角色 " + name);
  assert.deepEqual((await actorEdge()).point, edge.point);
  await win.locator(".stage-pins b").waitFor();
  console.log(
    "PASS last role stays on the board, pin hides and returns, undo and lane switches preserve the per-card choice",
  );
  await label("本次要求").first().fill("两人在整理衣领");
  await win.locator(".puzzle-track-head [aria-label=设置]").first().click();
  await win.locator(".graph-instruction textarea").last().fill("保留原构图");
  await click("关闭卡片详情");
  console.log(
    "PASS create cover, left click edit, personal save, use as main, pin and toggle",
  );
  await tile(name).click();
  await label("素材卡正文").fill("amber eyes");
  await click("保存卡片");
  const text = async () =>
    (await read()).promptGraph.nodes.find((n) => n.id === edge.from).source
      .text;
  assert.match(await text(), /silver/);
  await tile(name).click();
  await win.getByText(/同步到已用方案/).click();
  await click("保存并更新所选 1 组");
  assert.equal(await text(), "amber eyes");
  await click("素材库筛选与添加方式");
  await label("添加到栏目").selectOption("background");
  await win.keyboard.press("Escape");
  await tile(name).hover();
  await click("添加 " + name);
  assert((await read()).materials[0].categories.includes("背景"));
  await win
    .locator(".puzzle-dock-filters")
    .getByText("背景", { exact: true })
    .click();
  await tile(name).waitFor();
  const ref = () =>
    win
      .locator(".stage-ref")
      .filter({ has: label("用途 " + name) })
      .first();
  const refToggle = () => ref().locator(".graph-input-switch");
  await ref().locator("select").nth(1).selectOption(edge.from);
  await toggleActor().click();
  assert.equal(await ref().getAttribute("data-paused"), "true");
  assert.equal(await refToggle().getAttribute("aria-pressed"), "true");
  await refToggle().click();
  await toggleActor().click();
  assert.equal(await ref().getAttribute("data-paused"), "true");
  await refToggle().click();
  assert.equal(await ref().getAttribute("data-paused"), "false");
  await ref().locator("select").nth(1).selectOption("");
  await refToggle().click();
  assert.equal(await refToggle().getAttribute("aria-pressed"), "false");
  await label("角色自带服装").check();
  await click("设置");
  const inspectorSwitches = win.locator(".graph-input .graph-input-switch");
  await inspectorSwitches.first().waitFor();
  assert.equal(await inspectorSwitches.count(), 2);
  assert.equal(
    await inspectorSwitches.last().getAttribute("aria-pressed"),
    "false",
  );
  await inspectorSwitches.last().click();
  assert.equal(await ref().getAttribute("data-paused"), "false");
  await inspectorSwitches.last().click();
  console.log(
    "PASS scoped reference follows its owner, own mute survives, graph settings switch syncs both ways",
  );
  await win.getByText(/收到正文直接保留/).waitFor();
  await click("关闭卡片详情");
  const other = "舞台角色乙";
  await win
    .locator(".puzzle-dock-filters")
    .getByText("全部", { exact: true })
    .click();
  await click("新建卡片");
  await label("素材卡名称").fill(other);
  await label("素材卡正文").fill("black hair, orange jacket");
  await win.locator(".card-tags").getByText("角色", { exact: true }).click();
  await click("保存卡片");
  await click("素材库筛选与添加方式");
  await label("添加到栏目").selectOption("character");
  await win.keyboard.press("Escape");
  await tile(other).click({ button: "right" });
  await click("加入角色");
  const dressed = (await read()).promptGraph.edges.find(
    (e) => e.slot === "clothes",
  );
  assert(dressed?.forPerson);
  assert(
    (await read()).promptGraph.edges.some(
      (e) =>
        e.slot === "character" &&
        e.from === dressed.forPerson &&
        e.to === dressed.to,
    ),
  );
  await click("隐藏 角色 " + other);
  assert.equal(await win.locator(".puzzle-char-chip").count(), 2);
  assert.equal(
    await win.locator('.puzzle-char-chip[data-paused="true"]').count(),
    1,
  );
  assert.equal(
    await win
      .locator(".stage-ref")
      .filter({ has: label("用途 " + other) })
      .getAttribute("data-paused"),
    "true",
  );
  await shot("paused");
  const altEye = async (label) =>
    button(label)
      .first()
      .click({ modifiers: ["Alt"] });
  await altEye("恢复 角色 " + other);
  assert.equal(await win.locator(".stage-pins b").count(), 0);
  assert.equal(await refToggle().getAttribute("aria-pressed"), "false");
  await shot("solo");
  await altEye("切换独显 角色 " + name);
  await altEye("退出独显 角色 " + name);
  assert.equal(await button("恢复 角色 " + other).count(), 1);
  await win.locator(".stage-pins b").waitFor();
  console.log(
    "PASS Alt eye solos a hidden actor, switches, restores the mixed cast and preserves other lanes",
  );
  await click("方案更多操作");await click("存组合");
  await label("素材卡名称").fill("双栏方案");
  await click("保存卡片");
  const saved = (await read()).materials.find((m) => m.name === "双栏方案");
  assert(saved?.recipe && !JSON.stringify(saved).includes("两人在整理衣领"));
  await label("切换预设组合").first().selectOption(saved.id);
  assert.equal(await label("本次要求").first().inputValue(), "");
  await win.keyboard.press("Control+z");
  await win.getByRole("tab", { name: /星标与组合/ }).click();
  assert.equal(saved.recipe.node.edges.filter((e) => e.muted).length, 2);
  await click("添加 双栏方案");
  assert.equal(await button("恢复 角色 " + other).count(), 1);
  assert.equal(await refToggle().getAttribute("aria-pressed"), "false");
  assert.equal(await label("本次要求").first().inputValue(), "");
  await win.keyboard.press("Control+z");
  await win.getByRole("tab", { name: /项目卡片/ }).click();
  await label("本次要求").first().waitFor();
  assert.equal(await label("本次要求").first().inputValue(), "两人在整理衣领");
  console.log(
    "PASS check single-call policy and apply saved combination without temporary instructions",
  );
  await altEye("恢复 角色 " + other);
  await shot("stage");
  await size(1000, 700);
  await shot("narrow");
  await size(1920, 1080);
  await shot("wide");
  await click("节点连线");
  await click("拼图工作台");
  assert.equal(await label("本次要求").first().inputValue(), "两人在整理衣领");
  console.log(
    "PASS snapshot and explicit sync, multiple uses, resize, mode switching",
  );
  await close();
  await start();
  assert.equal(await label("本次要求").first().inputValue(), "两人在整理衣领");
  assert.ok(await label("角色自带服装").isChecked());
  await click("退出独显 角色 " + other);
  assert.equal(await button("恢复 角色 " + other).count(), 1);
  assert.equal(await refToggle().getAttribute("aria-pressed"), "false");
  await click("恢复 角色 " + other);
  await click("隐藏 角色 " + name);
  assert.equal(await win.locator(".stage-pins b").count(), 0);
  assert.equal(await button("隐藏 角色 " + other).count(), 1);
  await refToggle().click();
  assert.equal(await ref().getAttribute("data-paused"), "false");
  console.log(
    "PASS stored combination, switch between two actors, reference state and per-card settings after restart",
  );
  await click("设置");
  await win.getByText(/收到正文直接保留/).waitFor();
  await click("关闭卡片详情");
  await win.getByRole("tab", { name: /个人库/ }).click();
  await tile(name).waitFor();
  await tile(name)
    .locator("img")
    .evaluate((img) => img.decode());
  await click("空白创作");
  assert.equal(await label("本次要求").first().inputValue(), "");
  await tile(name).hover();
  await click("添加 " + name);
  await shot("reopened");
  const oldId = (await read()).id;
  await click("新建项目");
  await win.waitForFunction(
    (id) => window.__canvasRead().project.id !== id,
    oldId,
  );
  assert.equal((await read()).materials.length, 0);
  await win.getByRole("tab", { name: /个人库/ }).click();
  await label("角色自带服装").uncheck();
  await tile(name).hover();
  await click("添加 " + name);
  const newProject = await read();
  assert.equal(newProject.promptGraph.edges.length, 1);
  assert.equal(newProject.assets.length, 1);
  await win.locator(".stage-actor").evaluate((img) => img.decode());
  await shot("second-project");
  await tile(name).hover();
  await click("收藏 "+name);
  await win.locator(".material-tile button[aria-pressed=true]").first().waitFor();
  await tile(name).hover();
  await click("替换主图 "+name);
  await win.locator(".puzzle-hero-frame img").first().waitFor();
  assert.equal((await read()).promptGraph.edges.length,2);
  await win.keyboard.press("Control+z");
  assert.equal((await read()).promptGraph.edges.length,1);
  console.log("PASS favorite shared material and replace hero with undo");
  await tile(name).click({ button: "right" });
  win.once("dialog", (dialog) => dialog.accept());
  await win.locator(".stage-menu").getByText("删除卡片").click();
  await tile(name).waitFor({ state: "detached" });
  assert.equal((await read()).promptGraph.edges.length, 1);
  assert.deepEqual(errors, []);
  console.log(
    "PASS new project has no project-only cards, shared card available with intact image",
  );
  await close();
  console.log(
    "PASS saved project and personal cover, blank note after restart",
  );
}
main().catch(async (err) => {
  console.error(err, errors);
  process.exitCode = 1;
  if (app) {
    await shot("failure").catch(() => {});
    await app.close();
  }
});
