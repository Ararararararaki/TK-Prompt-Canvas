const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.resolve("test-results/personal-flow-"));
  for (const pack of ["safebooru-v1"]) {
    const src =
        process.env.TK_ILLUSTRATIONS ||
        path.resolve("../TK_Prompt_Canvas_Data/library", pack),
      dst = path.join(data, "library", pack);
    fs.mkdirSync(dst, { recursive: true });
    const catalog = JSON.parse(
      fs.readFileSync(path.join(src, "catalog.json"), "utf8"),
    ).slice(0, 2);
    fs.writeFileSync(path.join(dst, "catalog.json"), JSON.stringify(catalog));
    for (const r of catalog) {
      const f = r.id + "." + r.ext;
      assert(/^\d+\.(jpeg|png|webp)$/.test(f));
      fs.copyFileSync(path.join(src, f), path.join(dst, f));
    }
  }
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  console.log(data);
  const file = path.join(data, "library", "personal.json");
  const read = () => JSON.parse(fs.readFileSync(file, "utf8"));
  const app = await _electron.launch({
    executablePath: env.TK_CANVAS_TEST_EXE,
    args: env.TK_CANVAS_TEST_EXE ? ["--tk-e2e"] : [process.cwd(), "--tk-e2e"],
    env,
  });
  const w = await app.firstWindow();
  w.setDefaultTimeout(6000);
  const btn = (name) => w.getByRole("button", { name, exact: true });
  const tab = (name) => w.getByRole("tab", { name });
  const ready = async () => {
    await w.waitForFunction(() => window.__canvasRead?.().ready);
    await w.waitForTimeout(550);
  };
  const target = tab(/个人库/);
  const count = async (n) => {
    await tab(new RegExp("个人库 *" + n + "$")).waitFor();
    assert.equal(read().length, n);
    console.log("PASS personal", n);
  };
  const drag = async (from, to = target) => {
    await w.waitForTimeout(400);
    await from.scrollIntoViewIfNeeded();
    const a = await from.boundingBox();
    const x = a.x + a.width / 2,
      y = a.y + a.height / 2;
    await w.mouse.move(x, y);
    await w.mouse.down();
    await w.mouse.move(x + 10, y + 4);
    await w.waitForTimeout(150);
    await w.waitForTimeout(250);
    const b = await to.boundingBox();
    await w.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 3 });
    await w.waitForTimeout(150);
    for (let i = 0; i < 4; i++) {
      const pos = await to.boundingBox();
      await w.mouse.move(pos.x + pos.width / 2 + i, pos.y + pos.height / 2);
      await w.waitForTimeout(350);
      if ((await to.getAttribute("data-collecting")) === "true") break;
    }
    await w.waitForFunction(
      () => document.querySelector('[data-collecting="true"]'),
      null,
      { timeout: 4000 },
    );
    await w.mouse.up();
  };
  try {
    await ready();
    await btn("空白创作").press("Enter");
    await tab(/分类素材/).press("Enter");
    const add = w.locator('.illustration-shelf button[aria-label^="添加 "]');
    await add.first().press("Enter");
    await add.nth(1).press("Enter");
    const ref = w.locator(".stage-ref-open").first();
    await ref.waitFor();
    await drag(ref);
    await count(1);
    assert.equal(await w.locator(".stage-ref-open").count(), 2);
    await tab(/项目卡片/).press("Enter");
    const tiles = w.locator(".puzzle-dock-body .material-tile");
    const tile = (name) => tiles.filter({ hasText: name }).first();
    await tile("微笑 02").click({ button: "right" });
    await btn("存入个人库").press("Enter");
    await count(2);
    await drag(tile("微笑 02"));
    await w.waitForTimeout(400);
    assert.equal(read().length, 2);
    await tile("微笑 02").click({ button: "right" });
    await btn("加入角色").press("Enter");
    const char = w.locator(".puzzle-char-chip").first();
    await char.waitFor();
    await drag(char.locator(".puzzle-chip-name"));
    await count(3);
    assert.equal(await char.count(), 1);
    assert.equal(read()[0].card.categories[0], "角色");
    await w.locator(".stage-ref .graph-input-switch").first().press("Enter");
    await w
      .getByLabel("本次要求", { exact: true })
      .first()
      .fill("EXCLUDE_THIS_REQUEST");
    await drag(
      w.locator('[data-puzzle-drop="open-group"] .puzzle-drag-handle').first(),
    );
    await count(4);
    assert(read()[0].card.recipe);
    assert(!JSON.stringify(read()[0]).includes("EXCLUDE_THIS_REQUEST"));
    assert(read()[0].card.recipe.node.edges.some((e) => e.muted));
    for (const name of ["Rain", "Sun"]) {
      await btn("新建卡片").press("Enter");
      await w.getByLabel("素材卡名称").fill(name);
      await w.getByLabel("素材卡正文").fill("sky " + name);
      await btn("保存卡片").press("Enter");
      await btn("选择 " + name).press("Enter");
    }
    await btn("存入个人库 2").press("Enter");
    await count(6);
    await w.getByLabel("搜索素材卡").fill("Rain");
    await target.press("Enter");
    await w.waitForTimeout(400);
    assert.equal(await w.getByLabel("搜索素材卡").inputValue(), "");
    assert.equal(await tiles.count(), 6);
    const oldId = await w.evaluate(() => window.__canvasRead().project.id);
    w.on("dialog", (d) => d.accept());
    await btn("新建项目").press("Enter");
    await w.waitForFunction(
      (id) => window.__canvasRead().project.id !== id,
      oldId,
    );
    await w.reload();
    await ready();
    await target.press("Enter");
    await count(6);
    assert.equal(await char.count(), 0);
    await w.locator('button[title="套用组合"]').first().press("Enter");
    await char.waitFor();
    await ref.waitFor();
    assert.equal(await w.locator(".stage-ref-open").count(), 2);
    await w.waitForFunction(
      () => document.querySelector(".stage-ref-open img")?.naturalWidth > 0,
    );
    assert.equal(await w.locator('.stage-ref[data-paused="true"]').count(), 1);
    console.log("PASS cross-project restore");
  } catch (e) {
    console.log((await w.locator("body").innerText()).slice(-190));
    throw e;
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
