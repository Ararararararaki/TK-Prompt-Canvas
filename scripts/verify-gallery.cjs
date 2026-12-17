const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const sharp = require("sharp");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const live = process.env.TK_CANVAS_GALLERY_LIVE === "1";
const output = path.join(root, "test-results");
fs.mkdirSync(output, { recursive: true });
const run = fs.mkdtempSync(
  path.join(output, (live ? "gallery-live-" : "gallery-") + Date.now() + "-"),
);
const data = path.join(run, "data");
fs.mkdirSync(data, { recursive: true });
const requests = [];
const captions = [];
let sourceOutage = false;
let wiredIdentityPassed = false;
const processedIdentity =
  "rosmontis_(arknights), long gray hair, green eyes, cat ears";
const secondIdentity = "denia_(wuthering_waves), pink hair and blue eyes";
const wdModel =
  process.env.TK_CANVAS_TEST_WD14 ||
  process.env.TK_WD14_MODEL || path.join(root, "test-results", "wd14.onnx");
if (!live) {
  const index = path.join(run, "characters.json");
  fs.writeFileSync(
    index,
    JSON.stringify([
      {
        s: "denia_(wuthering_waves)",
        n: "Denia",
        cn: "Wuthering Waves",
        aliases: ["达妮娅", "達妮婭"],
      },
      {
        s: "rover_(wuthering_waves)",
        n: "Rover",
        cn: "Wuthering Waves",
        aliases: ["漂泊者"],
      },
    ]),
  );
  fs.mkdirSync(path.join(data, "characters"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "characters/settings.json"),
    JSON.stringify({ version: 1, file: index }),
  );
}

async function fixture() {
  const png = (width, height, background) =>
    sharp({ create: { width, height, channels: 3, background } })
      .png()
      .toBuffer();
  const [small, full, second, onlineOriginal] = await Promise.all([
    png(70, 90, "cadetblue"),
    png(840, 980, "slateblue"),
    png(840, 980, "burlywood"),
    png(600, 760, "seagreen"),
  ]);
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    const json = (body) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    };
    requests.push(url);
    if (url.pathname === "/v1/chat/completions" && req.method === "POST") {
      const chunks = [];
      req.on("data", (chunk) => chunks.push(chunk));
      req.on("end", () => {
        const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        const contents = body.messages.find(
          (message) => message.role === "user",
        ).content;
        captions.push({
          model: body.model,
          budget: body.max_tokens,
          request: JSON.parse(contents[0].text),
          image: contents.some((part) =>
            part.image_url?.url?.startsWith("data:image/jpeg;base64,"),
          ),
        });
        if (captions.length === 3 || captions.length === 4) {
          res.writeHead(200, { "Content-Type": "text/event-stream" });
          const delta =
            captions.length === 3
              ? { reasoning_content: "Private reasoning only" }
              : {
                  content:
                    "denia_(wuthering_waves), Denia faces the camera under soft light.",
                };
          res.end(
            "data: " +
              JSON.stringify({
                choices: [{ index: 0, delta, finish_reason: "stop" }],
              }) +
              "\n\ndata: [DONE]\n\n",
          );
          return;
        }
        if (captions.length >= 5 && captions.length <= 7) {
          json({
            choices: [
              {
                message: { content: null },
                finish_reason: captions.length >= 7 ? "content_filter" : "stop",
              },
            ],
          });
          return;
        }
        if (captions.length === 1) {
          json({
            choices: [
              {
                message: {
                  content: null,
                  reasoning_content: "Private reasoning only",
                },
                finish_reason: "length",
              },
            ],
          });
          return;
        }
        json({
          choices: [
            {
              message: {
                content: [
                  {
                    type: "text",
                    text:
                      captions.at(-1).request.aspect === "character"
                        ? processedIdentity
                        : captions
                              .at(-1)
                              .request.evidence.some(
                                (item) =>
                                  item.purpose === "NEW_IDENTITY" &&
                                  item.text?.includes(processedIdentity),
                              )
                          ? captions
                              .at(-1)
                              .request.evidence.some(
                                (item) =>
                                  item.purpose === "NEW_IDENTITY" &&
                                  item.text === secondIdentity,
                              )
                            ? JSON.stringify({people:[{identityIndex:1,side:"left",description:processedIdentity},{identityIndex:2,side:"right",description:secondIdentity}],scene:"Soft window light."})
                            : processedIdentity +
                              ", she sits facing the camera under soft window light."
                          : "denia_(wuthering_waves), Denia sits facing the camera in a wide composition under soft window light.",
                  },
                ],
              },
              finish_reason: "stop",
            },
          ],
        });
      });
      return;
    }
    if (url.pathname === "/anima/danbooru/suggest") {
      if (/莱瓦汀|laevatai/i.test(url.searchParams.get("q"))) {
        return json({
          suggestionDetails: [
            {
              tag: "laevatein_(touhou)",
              translation: "莱瓦汀 (东方Project)",
              postCount: 5218,
              category: "general",
            },
            {
              tag: "laevatain_(arknights)",
              translation: "莱瓦汀 (明日方舟)",
              postCount: 1041,
              category: "character",
            },
            {
              tag: "laevatain_(arknights)_(cosplay)",
              postCount: 8,
              category: "general",
            },
          ],
        });
      }
      return json({
        suggestionDetails: [
          {
            tag: "flower",
            translation: "花",
            postCount: 4200,
            category: "general",
            count_is_snapshot: true,
          },
        ],
      });
    }
    if (url.pathname === "/anima/danbooru/fuzzy") {
      return json({ changed: true, corrected: "standing" });
    }
    if (url.pathname === "/anima/gallery/sources") {
      if (sourceOutage) {
        res.statusCode = 503;
        return res.end(JSON.stringify({ error: "fixture sources offline" }));
      }
      return json({
        sources: [
          {
            id: "safebooru",
            label: "Safebooru",
            capabilities: { query: true },
          },
          { id: "civitai", label: "Civitai", capabilities: { query: false } },
        ],
      });
    }
    if (url.pathname.endsWith("/image")) {
      res.writeHead(200, { "Content-Type": "image/png" });
      return res.end(
        url.searchParams.get("url").includes("gallery-original")
          ? onlineOriginal
          : url.searchParams.get("url").includes("second")
            ? second
            : url.searchParams.get("url").includes("full")
              ? full
              : small,
      );
    }
    const post = {
      id: url.searchParams.has("cursor") ? "14" : "11",
      width: 840,
      height: 980,
      tags: ["street", "flower"],
      prompt: "A town street after rain.",
      preview_url: "https://example.com/small.png",
      full_url: url.searchParams.has("cursor")
        ? "https://example.com/full-second.png"
        : "https://example.com/full.png",
      source_url: "https://example.com/gallery/11",
    };
    if (url.pathname === "/anima/danbooru/posts") {
      const tags = url.searchParams.get("tags");
      return json({
        posts: tags.startsWith("standin ")
          ? []
          : [
              {
                id: 12,
                rating: "g",
                tag_string: "standing flower",
                preview_file_url: post.preview_url,
                file_url: "https://example.com/gallery-original.png",
              },
              ...(tags.startsWith("gallery-scroll ")
                ? Array.from({ length: 18 }, (_, i) => ({
                    ...post,
                    id: 40 + i,
                    rating: "g",
                  }))
                : []),
              ...(tags.includes("rating:g,s")
                ? [
                    { ...post, id: 15, rating: "s" },
                    { ...post, id: 16, rating: "q" },
                  ]
                : []),
            ],
      });
    }
    if (url.pathname.endsWith("/civitai/search"))
      return json({ items: [{ ...post, rating: "None" }] });
    if (url.pathname.endsWith("/safebooru/search")) {
      if (
        url.searchParams.get("query") === "retry-me" &&
        requests.filter(
          (request) => request.searchParams.get("query") === "retry-me",
        ).length === 1
      ) {
        res.statusCode = 503;
        return res.end(JSON.stringify({ error: "temporary fixture outage" }));
      }
      return json({
        items: [
          { ...post, rating: "g" },
          { ...post, id: "13", rating: "e" },
        ],
        next_cursor: url.searchParams.has("cursor") ? null : "fixture-next",
      });
    }
    res.writeHead(404).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return server;
}

async function main() {
  const server = live ? null : await fixture();
  let app;
  try {
    const executablePath = process.env.TK_CANVAS_TEST_EXE;
    const env = {
      ...process.env,
      TK_CANVAS_DATA: data,
      TK_CANVAS_BACKGROUND_TEST: "1",
    };
    delete env.ELECTRON_RUN_AS_NODE;
    const launch = () =>
      _electron.launch({
        executablePath,
        env,
        args: executablePath ? ["--tk-e2e"] : [root, "--tk-e2e"],
      });
    app = await launch();
    const win = await app.firstWindow();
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
    if (server) {
      await win.evaluate(async (url) => {
        await window.desktop.comfyUrl(url);
        localStorage.setItem(
          "tk-gallery-search-history-v1",
          JSON.stringify({ safebooru: ["legacy-lantern"] }),
        );
      }, `http://127.0.0.1:${server.address().port}`);
      await win.reload();
      await win.waitForFunction(() => window.__canvasRead?.().ready);
    }
    const button = (name) => win.getByRole("button", { name, exact: true });
    const read = () => win.evaluate(() => window.__canvasRead().project);
    const imageDialog = (name) =>
      win.getByRole("dialog", { name, exact: true });
    async function checkPreview(name, close = "button") {
      const dialog = imageDialog(name);
      await dialog.waitFor({ timeout: 5000 });
      const img = dialog.getByRole("img", { name, exact: true });
      assert.match(await img.getAttribute("src"), /\?full=1$/);
      const width = await img.evaluate(async (image) => {
        await image.decode();
        return image.naturalWidth;
      });
      if (close === "escape") await win.keyboard.press("Escape");
      else
        await dialog.getByRole("button", { name: "关闭面板" }).click({
          timeout: 5000,
        });
      await dialog.waitFor({ state: "hidden", timeout: 5000 });
      return width;
    }
    async function previewFromMenu(trigger, name, keyboard = false) {
      if (keyboard) await trigger.press("Shift+F10");
      else await trigger.click({ button: "right" });
      const menu = win.getByRole("menu", {
        name: "素材操作 " + name,
        exact: true,
      });
      await menu
        .getByRole("menuitem", { name: "放大查看", exact: true })
        .click({
          timeout: 5000,
        });
      const width = await checkPreview(name);
      await menu.waitFor({ state: "hidden", timeout: 5000 });
      return width;
    }
    await button("节点连线").click();
    if (!(await button("画廊").count())) await button("切换左侧资源区").click();
    await button("画廊").click();
    const gallery = win.getByRole("region", { name: "TK 多重画廊" });
    const hover = gallery.getByRole("button", {
      name: "悬浮预览",
      exact: true,
    });
    if ((await hover.getAttribute("aria-pressed")) === "true")
      await hover.click();
    const input = gallery.getByLabel("搜索画廊", { exact: true });
    const images = gallery.locator(".gallery-item");
    const sourceForPanel = (panel) =>
      panel.getByLabel("画廊图源", { exact: true });
    await images.first().waitFor({ timeout: 28000 });
    await input.fill(live ? "flower" : "street");
    await input.press("Enter");
    await win.waitForFunction(
      () =>
        document
          .querySelector(".gallery-results")
          ?.getAttribute("aria-busy") === "false",
    );
    await images.first().waitFor({ timeout: 28000 });
    assert.equal(await win.getByLabel("画廊图源").inputValue(), "safebooru");
    if (!live) {
      assert.equal(await images.count(), 1);
      assert(
        requests.some((url) => url.searchParams.get("query") === "street"),
      );
      await button("画廊下一页").click();
      await button("Safebooru #14").waitFor();
      await input.fill("unfinished street");
      await sourceForPanel(gallery).selectOption("civitai");
      await images.first().waitFor();
      await sourceForPanel(gallery).selectOption("safebooru");
      await button("Safebooru #14").waitFor();
      assert.equal(await input.inputValue(), "unfinished street");
      assert(
        requests.some(
          (url) =>
            url.searchParams.get("query") === "street" &&
            url.searchParams.get("cursor") === "fixture-next",
        ),
      );
      const history = gallery.getByRole("region", {
        name: "当前图源的搜索历史",
      });
      await gallery.getByRole("button", { name: "搜索历史" }).click();
      await history
        .getByRole("button", { name: "legacy-lantern", exact: true })
        .waitFor();
      await history
        .getByRole("button", { name: "删除历史 legacy-lantern", exact: true })
        .click();
      assert.equal(
        await history
          .getByRole("button", { name: "legacy-lantern", exact: true })
          .count(),
        0,
      );
      await history
        .getByRole("button", { name: "street", exact: true })
        .click();
      await button("Safebooru #11").waitFor();
      assert.equal(await input.inputValue(), "street");
      await input.fill("retry-me");
      await input.press("Enter");
      await gallery
        .getByRole("alert")
        .filter({ hasText: "temporary fixture outage" })
        .waitFor();
      await gallery.getByRole("button", { name: "重试取图" }).click();
      await button("Safebooru #11").waitFor();
      assert.equal(await input.inputValue(), "retry-me");
      await input.fill("street");
      await input.press("Enter");
      await button("Safebooru #11").waitFor();
    }
    const first = images.first();
    const title = await first.getAttribute("aria-label");
    await first.scrollIntoViewIfNeeded();
    await first.locator("img[src]").evaluate((img) => img.decode());
    const fullWidth = await previewFromMenu(first, title);
    if (!live) assert.equal(fullWidth, 840);
    await first.dblclick();
    assert.equal(await checkPreview(title), fullWidth);
    await first.click();
    await button("看大图").click();
    assert.equal(await checkPreview(title, "escape"), fullWidth);
    await button("保存到项目素材").click();
    await win.waitForFunction(
      () => window.__canvasRead().project.assets.length === 1,
    );
    assert.equal((await read()).promptGraph.nodes.length, 0);
    await button("加入画布").click();
    await win.getByRole("menuitem", { name: /^仅添加图片/ }).click();
    await win.waitForFunction(
      () => window.__canvasRead().project.promptGraph.nodes.length === 1,
    );
    const saved = await read();
    assert.equal(saved.assets.length, 1);
    assert.equal(saved.promptGraph.nodes[0].source.assetId, saved.assets[0].id);
    assert.equal(saved.assets[0].metadata.provenance.library, "TK 多重画廊");
    assert(
      saved.assets[0].path.startsWith(path.join(data, "library", "gallery")),
    );
    assert(fs.existsSync(saved.assets[0].path));
    const dropPoint = { x: 460, y: 310 };
    await first.dragTo(win.getByTestId("graph-canvas"), {
      targetPosition: dropPoint,
    });
    const expression = win.getByRole("menuitem", {
      name: "参考表情",
      exact: true,
    });
    await expression.waitFor({ timeout: 30000 });
    assert.match(await expression.getAttribute("title"), /眼神.*嘴部/);
    await capture(app, win, { path: path.join(run, "image-purpose.png") });
    await expression.click();
    await win.waitForFunction(
      () => window.__canvasRead().project.promptGraph.nodes.length === 3,
    );
    const afterDrop = await read();
    const expressionGraph = afterDrop.promptGraph;
    const view = afterDrop.workspace.graphViewport ?? { x: 68, y: 94, zoom: 1 };
    assert.deepEqual(
      afterDrop.workspace.graphViewport,
      saved.workspace.graphViewport,
    );
    assert(
      Math.abs(expressionGraph.nodes[1].x * view.zoom + view.x - dropPoint.x) <=
        2,
    );
    assert(
      Math.abs(expressionGraph.nodes[1].y * view.zoom + view.y - dropPoint.y) <=
        2,
    );
    const newCard = expressionGraph.nodes.find(
      (node) => node.role === "expression",
    );
    assert(newCard);
    assert.deepEqual(expressionGraph.edges, [
      { from: expressionGraph.nodes[1].id, to: newCard.id },
    ]);
    assert.equal(expressionGraph.nodes[1].source.assetId, saved.assets[0].id);
    await button("加入画布").click();
    await win.getByRole("menuitem", { name: "换人物", exact: true }).click();
    await win.waitForFunction(
      () => window.__canvasRead().project.promptGraph.nodes.length === 5,
    );
    const swap = (await read()).promptGraph;
    const swapCard = swap.nodes.find((node) => node.role === "replacement");
    assert(swapCard);
    assert(
      swap.edges.some(
        (edge) => edge.from === swapCard.anchorId && edge.to === swapCard.id,
      ),
    );
    await capture(app, win, { path: path.join(run, "project-gallery.png") });
    await win.locator(".resource-tabs > button",{hasText:"素材"}).click();
    const projectImage = win.getByRole("button", { name: "资源 " + title });
    assert.equal(await previewFromMenu(projectImage, title), fullWidth);
    await button("画廊").click();
    const source = win.getByLabel("画廊图源");
    await source.selectOption("civitai");
    await images.first().waitFor({ timeout: 28000 });
    assert.equal(await input.count(), 0);
    assert.equal(await source.inputValue(), "civitai");
    if (!live)
      assert(
        requests.some(
          (url) =>
            url.pathname.endsWith("/civitai/search") &&
            url.searchParams.get("nsfw") === "None",
        ),
      );
    await source.selectOption("danbooru");
    await images.first().waitFor({ timeout: 28000 });
    assert.equal(await button("筛选").count(), 1);
    await input.fill("花");
    const flower = win.locator('[role="option"][title="flower"]');
    await flower.waitFor({ timeout: 20000 });
    assert.match(await flower.innerText(), /花/);
    await input.press("ArrowDown");
    await input.press("Enter");
    assert.equal((await input.inputValue()).trim(), "flower");
    await input.fill("standin");
    await input.press("Enter");
    await win
      .getByText("已按「standing」匹配", { exact: true })
      .waitFor({ timeout: 32000 });
    assert.equal(await input.inputValue(), "standin");
    await images.first().waitFor();
    await input.fill("1girl -莱瓦汀 （明日方舟） standing");
    await input.evaluate((element) => {
      element.setSelectionRange(10, 10);
    });
    await input.press("ArrowRight");
    const characterMatch = win.getByRole("option", {
      name: /laevatain \(arknights\).*莱瓦汀.*明日方舟/,
    });
    await characterMatch.waitFor({ timeout: 20000 }).catch(async (error) => {
      const inputState = await input.evaluate((field) => ({
        value: field.value,
        caret: field.selectionStart,
        focused: field === document.activeElement,
      }));
      const options = await win.getByRole("option").allTextContents();
      console.error({ inputState, options });
      throw error;
    });
    assert.match(await characterMatch.innerText(), /[\d,]+/);
    assert.equal(await win.getByRole("option", { name: /touhou/i }).count(), 0);
    await capture(app, win, { path: path.join(run, "bilingual-gallery.png") });
    await input.press("ArrowDown");
    await input.press("Tab");
    assert.equal(
      await input.inputValue(),
      "1girl -laevatain_(arknights) standing",
    );
    assert.equal(
      await input.evaluate((element) =>
        element.value.slice(element.selectionStart),
      ),
      "standing",
    );
    await input.fill("莱瓦汀（明日方舟）");
    await input.press("Enter");
    await win
      .getByText("已按「laevatain_(arknights)」匹配", { exact: true })
      .waitFor({ timeout: 30000 });
    await input.fill("flower");
    await button("筛选").click();
    const filters = win.getByRole("region", { name: "画廊筛选" });
    await filters.waitFor();
    await capture(app, win, { path: path.join(run, "gallery-filters.png") });
    if (!live) {
      await filters.getByRole("button", { name: "敏感", exact: true }).click();
      await filters.getByLabel("时间").selectOption("1week");
      await filters.getByLabel("最低评分").selectOption("50");
      await filters.getByLabel("最低收藏").selectOption("10");
      await filters.getByLabel("画质").selectOption("4");
      await filters.getByLabel("方向").selectOption("portrait");
      await filters.getByLabel("文件类型").selectOption("gif");
      await filters.getByLabel("排序").selectOption("favorites");
      await filters.getByRole("button", { name: "应用筛选" }).click();
      await win.getByRole("button", { name: /Danbooru.*#15/ }).waitFor();
      assert.equal(
        await win.getByRole("button", { name: /Danbooru.*#16/ }).count(),
        0,
      );
      assert(
        requests.some(
          (url) =>
            url.searchParams.get("tags") ===
            "flower rating:g,s age:<1week score:>=50 favcount:>=10 mpixels:>=4 ratio:<1 filetype:gif order:favcount",
        ),
      );
      await win.locator(".resource-tabs > button",{hasText:"素材"}).click();
      await button("画廊").click();
      await win.getByRole("button", { name: /Danbooru.*#15/ }).waitFor();
      assert.equal(await source.inputValue(), "danbooru");
      assert.equal(await input.inputValue(), "flower");
      assert(
        requests.filter(
          (url) =>
            url.searchParams.get("tags") ===
            "flower rating:g,s age:<1week score:>=50 favcount:>=10 mpixels:>=4 ratio:<1 filetype:gif order:favcount",
        ).length === 1,
      );
      await gallery.getByRole("button", { name: "搜索历史" }).click();
      const danHistory = gallery.getByRole("region", {
        name: "当前图源的搜索历史",
      });
      assert.equal(
        await danHistory
          .getByRole("button", { name: "street", exact: true })
          .count(),
        0,
      );
      await danHistory
        .getByRole("button", { name: "莱瓦汀（明日方舟）", exact: true })
        .click();
      await win
        .getByText("已按「laevatain_(arknights)」匹配", { exact: true })
        .waitFor();
      assert.equal(await input.inputValue(), "莱瓦汀（明日方舟）");
      await input.fill("flower");
      await win.getByRole("button", { name: /^筛选/ }).click();
      await filters.getByRole("button", { name: "重置筛选" }).click();
      await win.getByRole("button", { name: /Danbooru.*#12/ }).waitFor();
      assert.equal(await images.count(), 1);
    } else {
      await filters
        .getByRole("button", { name: "高清壁纸", exact: true })
        .click();
      await win
        .getByRole("button", { name: "≥ 4 MP ×", exact: true })
        .waitFor();
      await images.first().waitFor({ timeout: 30000 });
      const dimensions = /^(\d+) × (\d+)/.exec(
        await images.first().getAttribute("title"),
      );
      assert(dimensions);
      const width = Number(dimensions[1]),
        height = Number(dimensions[2]);
      assert(width > height && width * height >= 4_000_000);
      await capture(app, win, {
        path: path.join(run, "wallpaper-results.png"),
      });
      await win.locator(".resource-tabs > button",{hasText:"素材"}).click();
      await button("画廊").click();
      await images.first().waitFor({ timeout: 30000 });
      assert.equal(await sourceForPanel(gallery).inputValue(), "danbooru");
      assert.equal(await input.inputValue(), "flower");
      await gallery
        .getByRole("button", { name: "≥ 4 MP ×", exact: true })
        .waitFor();
      await gallery.getByRole("button", { name: "搜索历史" }).click();
      await gallery
        .getByRole("region", { name: "当前图源的搜索历史" })
        .getByRole("button", { name: "flower", exact: true })
        .waitFor();
      await capture(app, win, {
        path: path.join(run, "live-gallery-resumed.png"),
      });
    }
    await button("人物").click();
    const characterInput = win.getByRole("combobox", {
      name: "搜索资源",
      exact: true,
    });
    await characterInput.fill("莱瓦汀（明日方舟）");
    await win
      .getByRole("option", {
        name: /laevatain \(arknights\).*莱瓦汀.*明日方舟/,
      })
      .waitFor({ timeout: 20000 });
    await characterInput.press("Tab");
    assert.equal(await characterInput.inputValue(), "laevatain_(arknights)");
    if (live) {
      await characterInput.fill("达妮娅（鸣潮）");
      const denia = win.getByRole("option", {
        name: /denia \(wuthering waves\).*达妮娅.*鸣潮/,
      });
      await denia.waitFor({ timeout: 20000 });
      assert.match(await denia.innerText(), /[\d,]+/);
      await characterInput.press("Tab");
      assert.equal(
        await characterInput.inputValue(),
        "denia_(wuthering_waves)",
      );
    }
    if (!live) {
      await win.locator(".resource-tabs > button",{hasText:"素材"}).click();
      const openGallery = button("打开画廊节点");
      await openGallery.click();
      const browser = win.getByRole("region", { name: "画廊节点浏览" });
      const galleryNode = win.getByRole("article", {
        name: "多重画廊",
        exact: true,
      });
      const initial = await read();
      assert.equal(initial.promptGraph.nodes.length, 6);
      await openGallery.click();
      assert.equal(
        (await read()).promptGraph.nodes.filter((node) => node.gallery).length,
        1,
      );
      const nodeThumb = browser.getByRole("button", { name: "Safebooru #11" });
      assert.equal(await previewFromMenu(nodeThumb, "Safebooru #11"), 840);
      await nodeThumb.dblclick();
      assert.equal(await checkPreview("Safebooru #11"), 840);
      await browser.getByText("当前输出 · Safebooru #11").waitFor();
      const target = initial.promptGraph.nodes.find(
        (node) => node.role === "expression",
      );
      const galleryId = initial.promptGraph.nodes.find(
        (node) => node.gallery,
      ).id;
      await galleryNode
        .getByRole("button", { name: "传出 多重画廊", exact: true })
        .click();
      await win.getByLabel("选择接收卡片").selectOption(target.id);
      await button("接入").click();
      const connected = (await read()).promptGraph.edges;
      assert(
        connected.some(
          (edge) => edge.from === galleryId && edge.to === target.id,
        ),
      );
      await browser.getByRole("button", { name: "查看当前输出图" }).click();
      assert.equal(await checkPreview("Safebooru #11"), 840);
      await browser.getByLabel("画廊图源").selectOption("civitai");
      await browser.locator(".gallery-item").first().waitFor();
      await browser.getByText("当前输出 · Safebooru #11").waitFor();
      await browser.getByLabel("画廊图源").selectOption("safebooru");
      await browser.getByRole("button", { name: "画廊下一页" }).click();
      await browser.getByRole("button", { name: "Safebooru #14" }).click();
      await browser.getByText("当前输出 · Safebooru #14").waitFor();
      const changed = await read();
      assert.equal(changed.promptGraph.nodes.length, 6);
      assert.equal(changed.assets.length, 2);
      assert.deepEqual(changed.promptGraph.edges, connected);
      assert.equal(
        changed.promptGraph.nodes.find((node) => node.gallery).source.assetId,
        changed.assets[1].id,
      );
      await browser.getByLabel("画廊图源").selectOption("project");
      await browser.getByLabel("搜索项目素材").fill("#11");
      const localThumb = browser.getByRole("button", { name: "Safebooru #11" });
      assert.equal(
        await previewFromMenu(localThumb, "Safebooru #11", true),
        840,
      );
      await localThumb.click();
      await browser.getByText("当前输出 · Safebooru #11").waitFor();
      assert.equal(
        (await read()).promptGraph.nodes.find((node) => node.gallery).source
          .assetId,
        changed.assets[0].id,
      );
      await browser.getByLabel("画廊图源").selectOption("safebooru");
      await browser.getByRole("button", { name: "Safebooru #14" }).waitFor();
      await browser.getByRole("button", { name: "画廊上一页" }).click();
      await galleryNode
        .getByRole("button", { name: "停用节点 多重画廊", exact: true })
        .click();
      await browser.waitFor({ state: "detached" });
      await galleryNode
        .getByRole("button", { name: "恢复节点 多重画廊", exact: true })
        .click();
      const activeThumb = browser.getByRole("button", {
        name: "Safebooru #11",
      });
      await activeThumb.waitFor();
      assert.equal(await activeThumb.getAttribute("aria-pressed"), "true");
      await capture(app, win, { path: path.join(run, "gallery-node.png") });
      await galleryNode
        .getByRole("button", { name: "快速反推", exact: true })
        .click();
      const quick = win.getByRole("dialog", { name: "图片快速反推" });
      await quick.getByLabel("反推方式").selectOption("composition");
      await quick.getByRole("button", { name: "设为默认方式" }).click();
      await quick.getByRole("button", { name: "关闭面板" }).click();

      const resource = win.getByRole("button", {
        name: "资源 " + title,
        exact: true,
      });
      await resource.click({ button: "right" });
      await win.getByRole("menuitem", { name: "换人物", exact: true }).click();
      assert.equal(
        await quick.getByLabel("反推方式").inputValue(),
        "replacement",
      );
      await quick.getByLabel("搜索新角色").fill("达妮娅");
      await quick.getByRole("button", { name: /达妮娅.*Denia/ }).click();
      await quick.getByRole("button", { name: "设为默认角色" }).click();
      const workspace = (await read()).workspace;
      assert.equal(workspace.quickPromptRole, "composition");
      assert.equal(
        workspace.quickPromptCharacter.id,
        "denia_(wuthering_waves)",
      );
      await quick.getByRole("button", { name: "关闭面板" }).click();
      await resource.click({ button: "right" });
      await win
        .getByRole("menuitem", { name: "快速反推", exact: true })
        .click();
      assert.equal(
        await quick.getByLabel("反推方式").inputValue(),
        "composition",
      );
      await quick.getByLabel("反推方式").selectOption("replacement");
      await quick.getByText("Denia", { exact: true }).waitFor();
      if (
        fs.existsSync(wdModel) &&
        fs.existsSync(wdModel.replace(/\.onnx$/i, ".csv"))
      ) {
        await win.evaluate(
          async ({ url, wdModel }) => {
            const config = await window.desktop.aiConfig();
            await window.desktop.aiSaveConfig(
              {
                ...config,
                source: "manual",
                transport: "api",
                url,
                model: "fixture-vision",
                wdModel,
                threshold: 0.2,
              },
              "fixture",
            );
          },
          { url: "http://127.0.0.1:" + server.address().port + "/v1", wdModel },
        );
        await quick
          .getByRole("button", { name: "生成提示词", exact: true })
          .click();
        await quick.getByLabel("生成结果").waitFor({ timeout: 60000 });
        assert.match(
          await quick.getByLabel("生成结果").inputValue(),
          /denia_\(wuthering_waves\)/,
        );
        assert.equal(captions.length, 2);
        assert.deepEqual(
          captions.map(({ budget }) => budget),
          [4096, 8192],
        );
        assert.deepEqual(captions[1].request, captions[0].request);
        assert(captions[1].image);
        assert.equal(captions[1].model, captions[0].model);
        assert.equal(captions[0].model, "fixture-vision");
        assert.equal(captions[0].request.aspect, "replacement");
        assert.deepEqual(
          captions[0].request.evidence.map((row) => row.purpose),
          ["ORIGINAL_FRAME", "NEW_IDENTITY"],
        );
        assert.equal(
          captions[0].request.evidence[1].canonicalTag,
          "denia_(wuthering_waves)",
        );
        assert(captions[0].image);
        assert(Array.isArray(captions[0].request.evidence[0].wd14.tags));
        assert.equal((await read()).promptGraph.nodes.length, 6);
        const panelColor = await quick.evaluate(
          (el) => getComputedStyle(el).backgroundColor,
        );
        assert.notEqual(panelColor, "rgba(0, 0, 0, 0)");
        await app.evaluate(({ clipboard }) => {
          let text = "";
          clipboard.writeText = (value) => {
            text = value;
          };
          clipboard.readText = () => text;
        });
        await quick.getByRole("button", { name: "复制", exact: true }).click();
        await quick.getByText("已复制", { exact: true }).waitFor();
        assert.match(
          await app.evaluate(({ clipboard }) => clipboard.readText()),
          /denia_\(wuthering_waves\)/,
        );
        await capture(app, win, {
          path: path.join(run, "quick-replacement.png"),
        });
        await quick
          .getByRole("button", { name: "加入工作流", exact: true })
          .click();
        const result = (await read()).promptGraph.nodes.at(-1);
        assert.equal(result.source.kind, "text");
        assert.match(result.source.text, /denia_\(wuthering_waves\)/);
        await resource.click({ button: "right" });
        await win
          .getByRole("menuitem", { name: "换人物", exact: true })
          .click();
        const generate = quick.getByRole("button", {
          name: "生成提示词",
          exact: true,
        });
        await generate.click();
        await quick.getByLabel("生成结果").waitFor({ timeout: 35000 });
        assert.equal(captions.length, 4);
        assert.deepEqual(
          captions.slice(2, 4).map(({ budget }) => budget),
          [4096, 4096],
        );
        await generate.click();
        await quick
          .getByRole("alert")
          .filter({ hasText: "重试后仍无正文" })
          .waitFor({ timeout: 35000 });
        assert.equal(captions.length, 6);
        await generate.click();
        await quick
          .getByRole("alert")
          .filter({ hasText: "content_filter" })
          .waitFor({ timeout: 35000 });
        assert.equal(captions.length, 7);
        assert.equal(await quick.getByLabel("生成结果").count(), 0);
        await quick
          .getByRole("button", { name: "连接设置", exact: true })
          .click();
        await win.getByRole("dialog", { name: "AI 描述助手" }).waitFor();
        await win
          .getByRole("button", { name: "关闭面板", exact: true })
          .click();
        await button("画廊").click();
        const danThumb = gallery.getByRole("button", { name: /Danbooru.*#12/ });
        await danThumb.click({ button: "right" });
        const menu = win.getByRole("menu", { name: /素材操作.*Danbooru/ });
        await menu
          .getByRole("menuitem", { name: "快速反推", exact: true })
          .click();
        await quick.getByRole("img", { name: /Danbooru.*#12/ }).waitFor();
        assert.equal(
          await quick.getByLabel("反推方式").inputValue(),
          "composition",
        );
        await quick.getByRole("button", { name: "关闭面板" }).click();
        await danThumb.focus();
        await danThumb.press("Shift+F10");
        await menu
          .getByRole("menuitem", { name: "换人物", exact: true })
          .waitFor();
        await capture(app, win, {
          path: path.join(run, "gallery-context-menu.png"),
        });
        await menu
          .getByRole("menuitem", { name: "换人物", exact: true })
          .click();
        await quick.getByRole("img", { name: /Danbooru.*#12/ }).waitFor();
        assert.equal(
          await quick.getByLabel("反推方式").inputValue(),
          "replacement",
        );
        await quick.getByText("Denia", { exact: true }).waitFor();
        const beforeGalleryPrompt = await read();
        await generate.click();
        await quick.getByLabel("生成结果").waitFor({ timeout: 35000 });
        assert.match(
          await quick.getByLabel("生成结果").inputValue(),
          /denia_\(wuthering_waves\)/,
        );
        assert.equal(captions.length, 8);
        assert(captions[7].image);
        assert.equal(captions[7].request.aspect, "replacement");
        assert(Array.isArray(captions[7].request.evidence[0].wd14.tags));
        assert.deepEqual((await read()).assets, beforeGalleryPrompt.assets);
        assert.deepEqual(
          (await read()).promptGraph,
          beforeGalleryPrompt.promptGraph,
        );
        await quick.getByRole("button", { name: "关闭面板" }).click();
      } else {
        await quick.getByRole("button", { name: "关闭面板" }).click();
        console.log("SKIP local WD14 fixture absent: " + wdModel);
      }
    }
    if (!live) {
      await button("画廊").click();
      await sourceForPanel(gallery).selectOption("civitai");
      await gallery.locator(".gallery-item").first().waitFor();
      await sourceForPanel(gallery).selectOption("danbooru");
      await input.fill("flower");
      await input.press("Enter");
      await gallery.getByRole("button", { name: /Danbooru.*#12/ }).waitFor();
      await input.fill("gallery-scroll");
      await input.press("Enter");
      await gallery.getByRole("button", { name: /Danbooru.*#57/ }).waitFor();
      const resultGrid = gallery.locator(".gallery-results");
      await resultGrid.evaluate((element) => {
        element.scrollTop = 310;
      });
      await win.waitForFunction(
        () =>
          document.querySelector(
            ".toolkit-gallery:not(.graph-gallery) .gallery-results",
          ).scrollTop > 300,
      );
      await button("切换左侧资源区").click();
      await gallery.waitFor({ state: "detached" });
      await button("切换左侧资源区").click();
      await gallery.getByRole("button", { name: /Danbooru.*#12/ }).waitFor();
      assert.equal(await input.inputValue(), "gallery-scroll");
      assert.equal(
        await resultGrid.evaluate((element) => element.scrollTop),
        310,
      );
      await input.fill("unsubmitted draft");
      const allowedToClose = app.waitForEvent("close");
      await button("关闭").click();
      await allowedToClose;
      sourceOutage = true;
      app = await launch();
      const recovered = await app.firstWindow();
      await recovered.waitForFunction(() => window.__canvasRead?.().ready);
      const reopened = recovered.getByRole("region", { name: "TK 多重画廊" });
      await reopened
        .getByRole("alert")
        .filter({ hasText: "fixture sources offline" })
        .waitFor();
      assert.equal(await sourceForPanel(reopened).inputValue(), "danbooru");
      assert.equal(
        await reopened.getByLabel("搜索画廊").inputValue(),
        "unsubmitted draft",
      );
      sourceOutage = false;
      await reopened.getByRole("button", { name: "刷新画廊" }).click();
      await reopened.getByRole("button", { name: /Danbooru.*#57/ }).waitFor();
      assert.equal(
        await reopened
          .locator(".gallery-results")
          .evaluate((element) => element.scrollTop),
        310,
      );
      await reopened.getByRole("button", { name: "搜索历史" }).click();
      const retainedHistory = reopened.getByRole("region", {
        name: "当前图源的搜索历史",
      });
      await retainedHistory
        .getByRole("button", { name: "flower", exact: true })
        .waitFor();
      assert.equal(
        await retainedHistory
          .getByRole("button", { name: "unsubmitted draft", exact: true })
          .count(),
        0,
      );
      await capture(app, recovered, {
        path: path.join(run, "gallery-history-reopened.png"),
      });
      await retainedHistory
        .getByRole("button", { name: "清空此图源历史" })
        .click();
      await retainedHistory.getByText("这个图源还没有搜索记录。").waitFor();
      await sourceForPanel(reopened).selectOption("safebooru");
      await reopened.getByRole("button", { name: "Safebooru #11" }).waitFor();
      await reopened.getByRole("button", { name: "搜索历史" }).click();
      await reopened
        .getByRole("button", { name: "street", exact: true })
        .waitFor();
      const updatedNode = recovered.getByRole("region", {
        name: "画廊节点浏览",
      });
      await updatedNode.getByText("当前输出 · Safebooru #11").waitFor();
      assert.equal(await sourceForPanel(updatedNode).inputValue(), "safebooru");
      await sourceForPanel(updatedNode).selectOption("project");
      assert.equal(
        await updatedNode.getByLabel("搜索项目素材").inputValue(),
        "#11",
      );
      if (captions.length === 8) {
        const card = (id) => recovered.locator(`[data-card-id="${id}"]`);
        const details = recovered.getByRole("complementary", {
          name: "卡片详情",
        });
        const closeDetails = details.getByRole("button", {
          name: "关闭卡片详情",
        });
        const person = card(newCard.id);
        const replacement = card(swapCard.id);
        const current = () =>
          recovered.evaluate(() => window.__canvasRead().project.promptGraph);
        const { nodes } = await current();
        const original = nodes.find((node) => node.id === swapCard.anchorId);
        const gallerySource = nodes.find((node) => node.gallery);
        await recovered
          .getByRole("button", { name: "查看全部", exact: true })
          .click();
        await person.getByLabel("处理方式").selectOption("character");
        await closeDetails.click();
        await person
          .getByRole("button", { name: "生成本步词", exact: true })
          .click();
        await person
          .getByText(processedIdentity, { exact: true })
          .waitFor({ timeout: 60000 });
        await replacement
          .getByRole("button", { name: "编辑", exact: true })
          .click();
        await details
          .getByRole("button", { name: "断开 " + original.label, exact: true })
          .click();
        const addSource = async (id, label = "选择来源卡片") => {
          await details.getByLabel(label).click();
          await details.locator(`[data-source-id="${id}"]`).click();
        };
        await addSource(newCard.id);
        await addSource(gallerySource.id);
        await details
          .getByRole("button", {
            name: "新人物 · " + newCard.label,
            exact: true,
          })
          .waitFor({ timeout: 5000 });
        assert.equal(
          (await current()).nodes.find((node) => node.id === swapCard.id)
            .identityId,
          undefined,
        );
        await capture(app, recovered, {
          path: path.join(run, "wired-identity.png"),
        });
        await closeDetails.click();
        await replacement
          .getByRole("button", { name: "生成本步词", exact: true })
          .click();
        const generated =
          processedIdentity +
          ", she sits facing the camera under soft window light.";
        await replacement
          .getByText(generated, { exact: true })
          .waitFor({ timeout: 60000 });
        const request = captions.at(-1).request;
        assert.equal(request.aspect, "replacement");
        assert.equal(request.evidence[0].purpose, "NEW_IDENTITY");
        assert.equal(request.evidence[0].text, processedIdentity);
        assert.equal(request.evidence[1].purpose, "ORIGINAL_FRAME");
        assert(Array.isArray(request.evidence[1].wd14.tags));
        await recovered
          .getByRole("button", { name: "文字", exact: true })
          .click();
        const textSource = (await current()).nodes.at(-1);
        await details.getByLabel("引用文字").fill(secondIdentity);
        await closeDetails.click();
        await recovered
          .getByRole("button", { name: "查看全部", exact: true })
          .click();
        await replacement
          .getByRole("button", { name: "编辑", exact: true })
          .click();
        await addSource(textSource.id);
        const left = details.getByLabel("替换原图里的谁 · " + newCard.label, {
          exact: true,
        });
        const right = details.getByLabel(
          "替换原图里的谁 · " + textSource.label,
          { exact: true },
        );
        await left.fill("画面左边穿黑外套的人");
        await right.fill("窗边的人");
        await right.press("Tab");
        const edges = (await current()).edges;
        await details
          .getByRole("button", {
            name: "改为补充参考 " + textSource.label,
            exact: true,
          })
          .click();
        await addSource(textSource.id, "选择新人物来源");
        assert.deepEqual(
          (await current()).edges.map(({ purpose, ...link }) => link),
          edges.map(({ purpose, ...link }) => link),
        );
        await capture(app, recovered, {
          path: path.join(run, "multiple-wired-identities.png"),
        });
        await details
          .getByRole("button", { name: "生成换人提示词", exact: true })
          .click();
        const multi = `On the left of the frame, ${processedIdentity}. On the right of the frame, ${secondIdentity}. Soft window light.`;
        await recovered.waitForFunction(
          (text) =>
            document.querySelector('[aria-label="编辑结果"]')?.value === text,
          multi,
          { timeout: 60000 },
        );
        const multiRequest = captions.at(-1).request;
        assert.deepEqual(
          multiRequest.evidence
            .filter((item) => item.purpose === "NEW_IDENTITY")
            .map(({ text, identityIndex, replaceTarget }) => [
              text,
              identityIndex,
              replaceTarget,
            ]),
          [
            [processedIdentity, 1, "画面左边穿黑外套的人"],
            [secondIdentity, 2, "窗边的人"],
          ],
        );
        await closeDetails.click();
        await person.getByRole("button", { name: /^停用节点/ }).click();
        await replacement
          .getByRole("button", { name: "编辑", exact: true })
          .click();
        await details
          .getByRole("button", {
            name: "已停用 · " + newCard.label,
            exact: true,
          })
          .waitFor();
        assert(
          await details
            .getByRole("button", { name: "生成换人提示词", exact: true })
            .isEnabled(),
        );
        await closeDetails.click();
        await person.getByRole("button", { name: /^恢复节点/ }).click();
        await replacement.getByText(multi, { exact: true }).waitFor();
        const exit = app.waitForEvent("close");
        await recovered
          .getByRole("button", { name: "关闭", exact: true })
          .click();
        await exit;
        app = await launch();
        const reopenedWindow = await app.firstWindow();
        await reopenedWindow.waitForFunction(
          () => window.__canvasRead?.().ready,
        );
        const reloaded = reopenedWindow.locator(
          `[data-card-id="${swapCard.id}"]`,
        );
        await reloaded.getByText(multi, { exact: true }).waitFor();
        await reloaded
          .getByRole("button", { name: "编辑", exact: true })
          .click();
        assert.equal(
          await reopenedWindow
            .getByLabel("替换原图里的谁 · " + textSource.label, { exact: true })
            .inputValue(),
          "窗边的人",
        );
        wiredIdentityPassed = true;
        console.log(
          "PASS Linked character prompt runs from card and picker, survives mute and restart",
        );
      }
    }
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify(
        {
          live,
          checked: [
            "source switch and search",
            "sidebar gallery preview by right-click, double-click and toolbar, closing via X and Escape",
            "project library preview by right-click and closing via X",
            "archive, reuse the same local asset, insert on workflow",
            "project library shows the asset",
            "native drag connects an expression reference, and direct add sets the replacement anchor",
            "bilingual suggestions fill the query and Danbooru displays the correction",
            "qualified Chinese work names match the correct counted tag, fill the caret token, and search directly",
            "the visible filter panel applies source-compatible filters and restores them when reopening the gallery",
            "the character search shares bilingual suggestions",
            ...(!live
              ? [
                  "gallery node reuses one reference across sources and local materials",
                  "gallery node previews online and project originals from context menu, double-click and selected output, and closes via X",
                  "legacy history, independent sources, retry, search drafts, filters, and pagination survive real navigation and restart",
                  "gallery thumbnail mouse and keyboard context menu reuses role, character and WD14 with original online image and preserves saved project",
                  "asset context generates with persisted role and character defaults",
                  "actual WD14, JSON and streaming empty response retries, explicit filter without retry, and settings link, if the configured ONNX is present",
                ]
              : []),
          ],
          fullWidth,
          wiredIdentityPassed,
        },
        null,
        2,
      ),
    );
    console.log(run);
  } catch (error) {
    if (app)
      await capture(app, await app.firstWindow(), {
        path: path.join(run, "failure.png"),
      }).catch(() => {});
    throw error;
  } finally {
    await app?.close();
    await new Promise((resolve) =>
      server ? server.close(resolve) : resolve(),
    );
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
