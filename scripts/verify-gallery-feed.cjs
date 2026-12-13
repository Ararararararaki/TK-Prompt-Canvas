const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const sharp = require("sharp");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "test-results");
fs.mkdirSync(output, { recursive: true });
const run = fs.mkdtempSync(path.join(output, "gallery-feed-"));
const data = path.join(run, "data");
const requests = [];
const imageRequests = [];
const checks = [];
let app,
  sourcesOffline = false,
  searchOutage = false,
  failedPage = false,
  aborted = 0;

async function main() {
  const png = await sharp({
    create: { width: 180, height: 240, channels: 3, background: "cadetblue" },
  })
    .png()
    .toBuffer();
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const json = (value, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(value));
    };
    if (url.pathname.endsWith("/sources"))
      return json(
        sourcesOffline
          ? { error: "sources temporarily offline" }
          : {
              sources: [
                {
                  id: "safebooru",
                  label: "Safebooru",
                  capabilities: { query: true },
                },
                {
                  id: "civitai",
                  label: "Civitai",
                  capabilities: { query: false },
                },
              ],
            },
        sourcesOffline ? 503 : 200,
      );
    if (url.pathname.endsWith("/image")) {
      imageRequests.push(url.searchParams.get("url"));
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(png);
    }
    if (url.pathname.endsWith("/suggest")) return json({ suggestions: [] });
    if (!url.pathname.endsWith("/search"))
      return json({ error: "unexpected route" }, 404);
    const query = url.searchParams.get("query") || "";
    const page = Number(url.searchParams.get("page") || url.searchParams.get("cursor") || 1);
    requests.push({ query, page, source: url.pathname });
    if (searchOutage) return json({ error: "temporary refresh failure" }, 503);
    if (query.startsWith("journey") && page === 2 && !failedPage) {
      failedPage = true;
      return json({ error: "temporary next-page failure" }, 503);
    }
    const reply = () =>
      json({
        items: Array.from({ length: 24 }, (_, index) => ({
          id: (page - 1) * 23 + index + 1,
          rating: url.pathname.includes("civitai") ? "None" : "g",
          tags: [query || "browse"],
          width: 180,
          height: 240,
          preview_url: `https://example.com/${encodeURIComponent(query)}/${page}/${index}-preview.png`,
          sample_url: index === 1 ? undefined : `https://example.com/${encodeURIComponent(query)}/${page}/${index}-sample.png`,
          full_url: `https://example.com/${encodeURIComponent(query)}/${(page - 1) * 23 + index + 1}.png`,
        })),
        next_cursor: page < 3 ? String(page + 1) : null,
      });
    if (query.startsWith("slow")) {
      res.on("close", () => {
        if (!res.writableEnded) aborted++;
      });
      const timer = setTimeout(() => {
        if (!res.destroyed) reply();
      }, 10000);
      res.on("close", () => clearTimeout(timer));
    } else reply();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const launch = async () => {
    const env = {
      ...process.env,
      TK_CANVAS_DATA: data,
      TK_CANVAS_BACKGROUND_TEST: "1",
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const executablePath = process.env.TK_CANVAS_TEST_EXE;
    app = await _electron.launch({
      executablePath,
      env,
      args: executablePath ? ["--tk-e2e"] : [root, "--tk-e2e"],
    });
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.__canvasRead?.().ready);
    assert.deepEqual(
      await (
        await app.browserWindow(page)
      ).evaluate((window) => [
        window.isVisible(),
        window.isFocused(),
        window.isFocusable(),
      ]),
      [false, false, false],
    );
    return page;
  };
  const count = async (panel, expected) => {
    await panel.locator(".gallery-results").evaluate(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });
    await panel.locator('.gallery-results[aria-busy="false"]').waitFor();
    await panel
      .locator(".gallery-item")
      .nth(expected - 1)
      .waitFor();
    assert.equal(await panel.locator(".gallery-item").count(), expected);
  };
  const scrollBottom = (panel) =>
    panel.locator(".gallery-results").evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
  const source = (panel) => panel.getByLabel("画廊图源", { exact: true });
  const query = (panel) => panel.getByLabel("搜索画廊", { exact: true });
  const check = (name) => {
    checks.push(name);
    console.log("PASS " + name);
  };
  const waitForServer = async (condition) => {
    const deadline = Date.now() + 5000;
    while (!condition()) {
      if (Date.now() > deadline)
        throw Error("Expected fixture request state was not reached");
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
  };
  try {
    let win = await launch();
    await win.evaluate(
      (url) => window.desktop.comfyUrl(url),
      `http://127.0.0.1:${server.address().port}`,
    );
    await win.getByRole("button", { name: "节点连线", exact: true }).click();
    if (!(await win.getByRole("button", { name: "画廊", exact: true }).count()))
      await win
        .getByRole("button", { name: "切换左侧资源区", exact: true })
        .click();
    await win.getByRole("button", { name: "画廊", exact: true }).click();
    let gallery = win.getByRole("region", { name: "TK 多重画廊", exact: true });
    await count(gallery, 24);
    await query(gallery).fill("journey");
    await query(gallery).press("Enter");
    await count(gallery, 24);
    const firstPicture = gallery.locator(".gallery-item").first();
    const hover = win.getByRole("complementary", { name: "画廊悬浮预览" });
    await firstPicture.hover();
    await hover.waitFor();
    await waitForServer(() =>
      imageRequests.some((url) => url.includes("/journey/1/0-sample.png")),
    );
    const sampleCount = () =>
      imageRequests.filter((url) => url.includes("/journey/1/0-sample.png"))
        .length;
    assert.equal(sampleCount(), 1);
    assert(!imageRequests.some((url) => url.endsWith("/journey/1.png")));
    await hover
      .locator('img[src*="size=hover"]')
      .evaluate((image) => image.decode());
    await capture(app, win, { path: path.join(run, "gallery-hover.png") });
    await win.keyboard.press("Escape");
    await hover.waitFor({ state: "hidden" });
    await query(gallery).hover();
    await firstPicture.hover();
    await hover.waitFor();
    await hover
      .locator('img[src*="size=hover"]')
      .evaluate((image) => image.decode());
    assert.equal(sampleCount(), 1);
    const toggleHover = gallery.getByRole("button", {
      name: "悬浮预览",
      exact: true,
    });
    await toggleHover.click();
    await firstPicture.hover();
    await new Promise((resolve) => setTimeout(resolve, 450));
    assert.equal(await hover.count(), 0);
    await toggleHover.click();
    check(
      "hover uses the gallery sample instead of the original, reuses the cached sample and can be turned off",
    );
    assert(!imageRequests.some((url) => url.endsWith("/journey/2.png")));
    await gallery.locator(".gallery-item").nth(1).hover();
    await hover.waitFor();
    await hover
      .locator('img[src*="size=hover"]')
      .evaluate((image) => image.decode());
    assert.equal(imageRequests.filter((url) => url.endsWith("/journey/2.png")).length, 1);
    await win.keyboard.press("Escape");
    await hover.waitFor({ state: "detached" });
    check("hover falls back to a bounded derivative when the source has no intermediate image");
    await gallery.getByRole("button", { name: /^筛选/ }).click();
    await gallery.getByLabel(/^最低评分/).selectOption("50");
    await gallery
      .getByRole("button", { name: "应用筛选", exact: true })
      .click();
    await count(gallery, 24);
    await scrollBottom(gallery);
    await gallery
      .getByRole("button", { name: "重试加载下一页", exact: true })
      .waitFor();
    assert.equal(await gallery.locator(".gallery-item").count(), 24);
    for (let index = 0; index < 5; index++) await scrollBottom(gallery);
    assert.equal(
      requests.filter(
        (item) => item.query.startsWith("journey") && item.page === 2,
      ).length,
      1,
    );
    await gallery
      .getByRole("button", { name: "重试加载下一页", exact: true })
      .click();
    await count(gallery, 47);
    check(
      "infinite scrolling preserves earlier results, retry keeps the same cursor, overlapping images deduplicate",
    );
    await scrollBottom(gallery);
    await count(gallery, 70);
    searchOutage = true;
    await gallery
      .getByRole("button", { name: "刷新画廊", exact: true })
      .click();
    await gallery
      .getByRole("status")
      .filter({ hasText: "刷新失败，已保留之前的图片" })
      .waitFor();
    await count(gallery, 70);
    searchOutage = false;
    check(
      "a failed refresh preserves the complete loaded feed and can be retried",
    );
    await gallery.getByLabel("跳转画廊已浏览页").selectOption("0");
    assert.equal(
      await gallery
        .locator(".gallery-results")
        .evaluate((element) => element.scrollTop),
      0,
    );
    await gallery.getByLabel("跳转画廊已浏览页").selectOption("2");
    await gallery
      .getByRole("button", { name: "Safebooru #60", exact: true })
      .click();
    const scroll = await gallery
      .locator(".gallery-results")
      .evaluate((element) => element.scrollTop);
    const beforeSwitch = requests.filter((item) =>
      item.query.startsWith("journey"),
    ).length;
    await query(gallery).fill("unsubmitted journey draft");
    await source(gallery).selectOption("civitai");
    await count(gallery, 24);
    await source(gallery).selectOption("safebooru");
    await count(gallery, 70);
    assert.equal(
      requests.filter((item) => item.query.startsWith("journey")).length,
      beforeSwitch,
    );
    assert.equal(
      await query(gallery).inputValue(),
      "unsubmitted journey draft",
    );
    assert.equal(
      await gallery
        .getByRole("button", { name: "Safebooru #60", exact: true })
        .getAttribute("aria-pressed"),
      "true",
    );
    assert.equal(
      await gallery
        .locator(".gallery-results")
        .evaluate((element) => element.scrollTop),
      scroll,
    );
    await win
      .getByRole("button", { name: "切换左侧资源区", exact: true })
      .click();
    await gallery.waitFor({ state: "detached" });
    await win
      .getByRole("button", { name: "切换左侧资源区", exact: true })
      .click();
    await count(gallery, 70);
    assert.equal(
      await gallery
        .locator(".gallery-results")
        .evaluate((element) => element.scrollTop),
      scroll,
    );
    check(
      "source switch and resource-panel reopen retain loaded pages, search draft, filters, selection, and exact scroll",
    );
    await capture(app, win, { path: path.join(run, "continuous-gallery.png") });
    const close = app.waitForEvent("close");
    await win.getByRole("button", { name: "关闭", exact: true }).click();
    await close;
    sourcesOffline = true;
    win = await launch();
    gallery = win.getByRole("region", { name: "TK 多重画廊", exact: true });
    await count(gallery, 70);
    await gallery
      .getByRole("alert")
      .filter({ hasText: "sources temporarily offline" })
      .waitFor();
    assert.equal(
      await query(gallery).inputValue(),
      "unsubmitted journey draft",
    );
    assert.equal(
      await gallery
        .locator(".gallery-results")
        .evaluate((element) => element.scrollTop),
      scroll,
    );
    assert.equal(
      requests.filter((item) => item.query.startsWith("journey")).length,
      beforeSwitch,
    );
    await gallery
      .getByRole("button", { name: "Safebooru #60", exact: true })
      .locator("img[src]")
      .evaluate((image) => image.decode());
    await gallery.getByRole("button", { name: /^筛选/ }).click();
    assert.equal(await gallery.getByLabel(/^最低评分/).inputValue(), "50");
    await gallery
      .getByRole("button", { name: "应用筛选", exact: true })
      .press("Escape");
    check(
      "application restart restores cached pages and working thumbnails while source discovery is offline",
    );
    sourcesOffline = false;
    await gallery
      .getByRole("button", { name: "刷新画廊", exact: true })
      .click();
    await count(gallery, 70);
    await query(gallery).fill("slow");
    await query(gallery).press("Enter");
    await win.waitForFunction(
      () =>
        document
          .querySelector('[aria-label="TK 多重画廊"] .gallery-results')
          .getAttribute("aria-busy") === "true",
    );
    await waitForServer(() =>
      requests.some((item) => item.query.startsWith("slow")),
    );
    await query(gallery).fill("fast");
    await query(gallery).press("Enter");
    await count(gallery, 24);
    assert.match(
      await gallery.locator(".gallery-item").first().getAttribute("title"),
      /fast/,
    );
    await waitForServer(() => aborted === 1);
    check(
      "a new search cancels the in-flight HTTP request and cannot be overwritten by stale results",
    );
    await win
      .getByRole("button", { name: "打开画廊节点", exact: true })
      .click();
    const browser = win.getByRole("region", {
      name: "画廊节点浏览",
      exact: true,
    });
    await source(browser).selectOption("safebooru");
    await count(browser, 24);
    await query(browser).fill("node");
    await query(browser).press("Enter");
    await count(browser, 24);
    await scrollBottom(browser);
    await count(browser, 47);
    await browser.getByLabel("跳转画廊已浏览页").selectOption("1");
    await browser
      .getByRole("button", { name: "Safebooru #30", exact: true })
      .click();
    await browser.getByText("当前输出 · Safebooru #30").waitFor();
    const article = win.getByRole("article", { name: "多重画廊", exact: true });
    await article
      .getByRole("button", { name: "停用节点 多重画廊", exact: true })
      .click();
    await browser.waitFor({ state: "detached" });
    await article
      .getByRole("button", { name: "恢复节点 多重画廊", exact: true })
      .click();
    await count(browser, 47);
    assert.equal(await query(browser).inputValue(), "node");
    assert.equal(await query(gallery).inputValue(), "fast");
    await browser.getByText("当前输出 · Safebooru #30").waitFor();
    await capture(app, win, {
      path: path.join(run, "gallery-node-resumed.png"),
    });
    check(
      "the gallery node shares continuous browsing and independently retains its conditions and selected output when disabled and restored",
    );
    await query(browser).hover();
    await browser.getByRole("button", { name: "Safebooru #31", exact: true }).hover();
    const nodeHover = win.getByRole("complementary", { name: "画廊悬浮预览" });
    await nodeHover.waitFor({ timeout: 7000 });
    await nodeHover.locator('img[src*="size=hover"]').evaluate((image) => image.decode());
    assert(await nodeHover.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      return rect.bottom <= window.innerHeight - 10 && rect.right <= window.innerWidth - 10;
    }), "preview must fit the native window even when its thumbnail is low in the canvas");
    await capture(app, win, { path: path.join(run, "gallery-node-hover.png") });
    await win.keyboard.press("Escape");
    await nodeHover.waitFor({ state: "detached" });
    await browser.getByText("当前输出 · Safebooru #30").waitFor();
    check("hover works inside the gallery node without changing its selected output");
    const before = await win.evaluate(() => window.__canvasRead().project);
    const searchBox = await query(browser).boundingBox();
    const x = searchBox.x + searchBox.width / 2;
    const y = searchBox.y + searchBox.height / 2;
    await win.mouse.move(x, y);
    await win.mouse.down({ button: "middle" });
    await win.mouse.move(x + 33, y + 22, { steps: 6 });
    await win.mouse.up({ button: "middle" });
    const after = await win.evaluate(() => window.__canvasRead().project);
    assert.deepEqual(after.workspace.graphViewport, {
      ...before.workspace.graphViewport,
      x: before.workspace.graphViewport.x + 33,
      y: before.workspace.graphViewport.y + 22,
    });
    assert.deepEqual(after.promptGraph, before.promptGraph);
    assert.equal(await query(browser).inputValue(), "node");
    check(
      "middle drag on a gallery node search field pans the workflow instead of changing the node",
    );
    for(const region of [browser,gallery]){
      const beforeJump=requests.length;
      const input=region.getByLabel("输入页码跳转");
      await input.fill("80");
      await input.press("Enter");
      await region.getByRole("button",{name:"Safebooru #1818",exact:true}).waitFor({timeout:12000});
      assert.deepEqual(requests.slice(beforeJump).map(r=>r.page),[80]);
      await input.fill("15");await input.press("Enter");
      await region.getByRole("button",{name:"Safebooru #323",exact:true}).waitFor({timeout:12000});
      assert.equal(requests.at(-1).page,15);
    }
    check("jump forward and backward to unseen pages in both entrances without fetching intermediate pages");
    await capture(app,win,{path:path.join(run,"direct-pages.png")});
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify({ checks, requests, aborted, hidden: true }, null, 2),
    );
    console.log(run);
  } catch (error) {
    fs.writeFileSync(
      path.join(run, "failure.json"),
      JSON.stringify(
        { error: String(error), checks, requests, aborted },
        null,
        2,
      ),
    );
    if (app)
      await capture(app, await app.firstWindow(), {
        path: path.join(run, "failure.png"),
      }).catch(() => {});
    throw error;
  } finally {
    await app?.close();
    await new Promise((resolve) => server.close(resolve));
  }
}
main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
