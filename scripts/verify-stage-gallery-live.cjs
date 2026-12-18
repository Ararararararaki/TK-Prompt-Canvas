// Read-only UI check against the already running gallery. Never start a host.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");
async function main() {
  const root = path.resolve(__dirname, ".."),
    run = fs.mkdtempSync(
      path.join(root, "test-results", "stage-gallery-live-"),
    );
  console.log(run);
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = env.TK_CANVAS_TEST_EXE;
  const app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  let win;
  try {
    win = await app.firstWindow();
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    assert(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().every(
          (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
        ),
      ),
    );
    await win.getByRole("button", { name: "画廊", exact: true }).click();
    const gallery = win.getByRole("region", { name: "TK 多重画廊" });
    const source = gallery.getByLabel("画廊图源");
    await source.selectOption("danbooru");
    async function visibleTile(mode) {
      await gallery.locator('.gallery-results[aria-busy="false"]').waitFor({timeout:45000});
      const tile = gallery.locator(".gallery-item img[src]").first();
      await tile.waitFor({ state: "visible", timeout: 12000 });
      await tile.evaluate(img=>img.decode());
      const box = await tile.boundingBox();
      assert(box.width > 80 && box.height > 80);
      console.log("PASS", mode, box.width, box.height);
    }
    await visibleTile("independent");
    const preview = gallery.getByRole("button",{name:"悬浮预览"});
    await preview.click();
    assert.match(await preview.innerText(), /关/);
    await gallery.locator(".gallery-item").first().hover();
    await win.waitForTimeout(450);
    assert.equal(await win.locator(".gallery-hover").count(), 0);
    await preview.click();
    await gallery.locator(".gallery-item").first().hover();
    await win.locator(".gallery-hover").waitFor({timeout:3000});
    await win.keyboard.press("Escape");
    const toggle = gallery.getByLabel("独立画廊");
    await toggle.waitFor();
    assert(await toggle.isChecked());
    await toggle.uncheck();
    await gallery.getByText("随 ComfyUI").waitFor();
    await visibleTile("ComfyUI");
    await toggle.check();
    await gallery.getByRole("button", { name: "重启画廊" }).click();
    await gallery.getByRole("button", { name: "重启画廊" }).waitFor();
    await visibleTile("restarted");
    console.log("PASS gallery mode switch");
    const labels = () =>
      gallery
        .locator(".gallery-item")
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getAttribute("aria-label").split("#").at(-1)),
        );
    await gallery.getByLabel("画廊图源").selectOption("danbooru");
    if(!(await gallery.getByLabel("时间").isVisible()))await gallery.locator(".studio-filter").click();
    const filters = win.getByRole("region", { name: "画廊筛选" });
    const rating = name => filters.locator(".gallery-filter-ratings").getByRole("button", {name, exact:true});
    const summary = filters.locator('[title="恢复默认分级"]');
    await rating("敏感").click();
    await rating("可疑").click();
    assert.match(await summary.innerText(), /普通、敏感、可疑/);
    assert.equal(await rating("敏感").locator("svg").count(), 1);
    assert.equal(await gallery.locator(".studio-filter span").innerText(), "1");
    await rating("敏感").click();
    assert.match(await summary.innerText(), /普通、可疑/);
    await rating("全部分级").click();
    assert.match(await summary.innerText(), /全部分级/);
    await summary.click();
    assert.equal(await rating("普通").getAttribute("aria-pressed"), "true");
    await rating("敏感").click();
    await win.keyboard.press("Escape");
    await gallery.locator(".studio-filter").click();
    assert.equal(await rating("敏感").getAttribute("aria-pressed"), "false");
    assert.equal(await summary.count(), 0);
    console.log("PASS live rating summary, toggle, reset and cancel");
    await filters.getByLabel("时间").selectOption("1year");
    await filters.getByLabel("最低评分").selectOption("50");
    await filters.getByRole("button", { name: "应用筛选" }).click();
    const go = gallery.getByLabel("输入页码跳转");
    await go.fill("80");
    await go.press("Enter");
    async function check(page) {
      await gallery
        .locator(
          'select[aria-label="跳转画廊已浏览页"] option:checked[value="' +
            (page - 1) +
            '"]',
        )
        .waitFor({ state: "attached" });
      const native = await fetch(
        "http://127.0.0.1:8188/anima/danbooru/posts?tags=rating%3Ag+age%3A%3C1year+score%3A%3E%3D50&page=" +
          page +
          "&limit=24",
      );
      assert(native.ok);
      const { posts } = await native.json();
      const actual = await labels();
      const expected = posts.filter(
        (p) =>
          p.rating === "g" &&
          (p.file_url || p.large_file_url) &&
          !["webm", "mp4", "zip"].includes(p.file_ext),
      );
      assert(expected.length > 0);
      assert(expected.every((p) => actual.includes(String(p.id))));
      console.log(
        "PASS page",
        page,
        "returned",
        posts.length,
        "eligible",
        expected.length,
        "loaded",
        actual.length,
      );
      await gallery
        .locator(
          '.gallery-item[data-gallery-page="' + (page - 1) + '"] img[src]',
        )
        .first()
        .evaluate((img) => img.decode());
      await capture(app, win, {
        path: path.join(run, "page-" + page + ".png"),
      });
    }
    await check(80);
    await gallery.getByLabel("画廊下一页").click();
    await check(81);
    await win.locator(".resource-tabs > button", { hasText: "素材" }).click();
    await win.getByRole("button", { name: "画廊", exact: true }).click();
    await check(81);
  } catch (e) {
    if (win)
      await capture(app, win, { path: path.join(run, "failure.png") }).catch(
        () => {},
      );
    throw e;
  } finally {
    await app.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
