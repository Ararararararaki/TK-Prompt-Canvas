// Read-only real-source check; no originals, AI requests, or user data are imported.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");
const root = path.resolve(__dirname, "..");
const run = fs.mkdtempSync(
  path.join(root, "test-results", "gallery-feed-live-"),
);
let app;
async function main() {
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.TK_CANVAS_TEST_EXE;
  app = await _electron.launch({
    executablePath,
    env,
    args: executablePath ? ["--tk-e2e"] : [root, "--tk-e2e"],
  });
  const win = await app.firstWindow();
  try {
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    assert.deepEqual(
      await (
        await app.browserWindow(win)
      ).evaluate((window) => [
        window.isVisible(),
        window.isFocused(),
        window.isFocusable(),
      ]),
      [false, false, false],
    );
    if (!(await win.getByRole("button", { name: "画廊", exact: true }).count()))
      await win
        .getByRole("button", { name: "切换左侧资源区", exact: true })
        .click();
    await win.getByRole("button", { name: "画廊", exact: true }).click();
    const gallery = win.getByRole("region", {
      name: "TK 多重画廊",
      exact: true,
    });
    const source = gallery.getByLabel("画廊图源", { exact: true });
    await source
      .locator('option[value="safebooru"]')
      .waitFor({ state: "attached", timeout: 30000 });
    await source.selectOption("safebooru");
    const query = gallery.getByLabel("搜索画廊", { exact: true });
    await query.fill("scenery");
    await query.press("Enter");
    await gallery.locator(".gallery-item").first().waitFor({ timeout: 45000 });
    await gallery.locator('.gallery-results[aria-busy="false"]').waitFor();
    const firstKeys = await gallery
      .locator(".gallery-item img")
      .evaluateAll((images) =>
        images.map((image) => image.dataset.thumbnail),
      );
    await win.waitForFunction(
      () => document.querySelector('.gallery-item img')?.naturalWidth > 0,
      null,
      { timeout: 45000 },
    );
    assert(firstKeys.length > 0);
    await gallery.locator(".gallery-item").first().hover();
    const hover = win.getByRole("complementary", {
      name: "画廊悬浮预览",
      exact: true,
    });
    await hover.waitFor();
    await win.waitForFunction(
      () => document.querySelector('.gallery-hover img[src*="size=hover"]')?.naturalWidth > 0,
      null,
      { timeout: 45000 },
    );
    const thumbWidth = await gallery.locator(".gallery-item img").first().evaluate((img) => img.naturalWidth);
    const previewWidth = await hover.locator('img[src*="size=hover"]').evaluate((img) => img.naturalWidth);
    assert(previewWidth > thumbWidth, `Preview width ${previewWidth} versus thumbnail width ${thumbWidth}`);
    await capture(app, win, { path: path.join(run, "real-source-hover.png") });
    await win.keyboard.press("Escape");
    await hover.waitFor({ state: "detached" });
    assert.equal(
      await gallery
        .getByRole("button", { name: "加载更多", exact: true })
        .count(),
      1,
      "Real source must offer another page",
    );
    await gallery.locator(".gallery-results").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await win.waitForFunction(
      (previous) =>
        document.querySelectorAll('[aria-label="TK 多重画廊"] .gallery-item')
          .length > previous,
      firstKeys.length,
      { timeout: 45000 },
    );
    const keys = await gallery
      .locator(".gallery-item img")
      .evaluateAll((images) =>
        images.map((image) => image.dataset.thumbnail),
      );
    assert.equal(new Set(keys).size, keys.length);
    assert(firstKeys.every((key) => keys.includes(key)));
    const scroll = await gallery
      .locator(".gallery-results")
      .evaluate((element) => element.scrollTop);
    await capture(app, win, {
      path: path.join(run, "real-source-continuous.png"),
    });
    await win
      .getByRole("button", { name: "切换左侧资源区", exact: true })
      .click();
    await gallery.waitFor({ state: "detached" });
    await win
      .getByRole("button", { name: "切换左侧资源区", exact: true })
      .click();
    await gallery
      .locator(".gallery-item")
      .nth(keys.length - 1)
      .waitFor({ timeout: 30000 });
    assert.equal(await query.inputValue(), "scenery");
    assert.equal(await source.inputValue(), "safebooru");
    assert.equal(
      await gallery
        .locator(".gallery-results")
        .evaluate((element) => element.scrollTop),
      scroll,
    );
    const result = {
      source: "safebooru",
      query: "scenery",
      initial: firstKeys.length,
      loaded: keys.length,
      unique: true,
      existingRetained: true,
      reopened: true,
      hover: true,
      thumbWidth,
      previewWidth,
      live: true,
      hidden: true,
      generated: false,
    };
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(result);
    console.log(run);
  } catch (error) {
    await capture(app, win, { path: path.join(run, "failure.png") }).catch(
      () => {},
    );
    fs.writeFileSync(
      path.join(run, "failure.json"),
      JSON.stringify({ error: String(error), live: true }, null, 2),
    );
    throw error;
  } finally {
    await app?.close();
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
