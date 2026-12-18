// Isolated Canvas gallery and the existing ComfyUI host. Never start ComfyUI.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");
async function main() {
  const root = path.resolve(__dirname, ".."),
    run = fs.mkdtempSync(
      path.join(root, "test-results", "gallery-chips-live-"),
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
      await gallery
        .locator('.gallery-results[aria-busy="false"]')
        .waitFor({ timeout: 45000 });
      const tile = gallery.locator(".gallery-item img[src]").first();
      await tile.waitFor({ state: "visible", timeout: 12000 });
      await tile.evaluate((img) => img.decode());
      const box = await tile.boundingBox();
      assert(box.width > 80 && box.height > 80);
      console.log("PASS", mode, box.width, box.height);
    }
    await visibleTile("independent");

    const toggle = gallery.getByLabel("独立画廊");
    if (!(await toggle.isChecked())) await toggle.check();
    for (const mode of ["independent", "ComfyUI"]) {
      if (mode === "ComfyUI") {
        await toggle.uncheck();
        await gallery.getByText("随 ComfyUI").waitFor();
      }
      await visibleTile(mode);
      const tile = gallery.locator(".gallery-item").first();
      await tile.hover();
      const hover = win.locator(".gallery-hover");
      await hover.waitFor({ timeout: 6000 });
      const chips = hover.locator(".gallery-tag-section span");
      await chips.first().waitFor({ timeout: 5000 });
      const name = await tile.getAttribute("aria-label");
      const tag = await chips.first().locator("button").first().textContent();
      console.log(
        mode,
        "tags",
        await chips.count(),
        "groups",
        await hover.locator(".gallery-tag-section").count(),
      );
      await chips.first().locator("button").last().click();
      assert.equal(
        await gallery.getByRole("button", { name, exact: true }).count(),
        0,
      );
      await gallery.getByLabel("管理屏蔽词").press("Enter");
      await gallery.getByTitle("解除屏蔽 " + tag, { exact: true }).click();
      await gallery.getByLabel("关闭屏蔽词").press("Enter");
      await gallery
        .getByRole("button", { name, exact: true })
        .waitFor({ timeout: 5000 });
      console.log("PASS block and restore", mode);
    }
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
