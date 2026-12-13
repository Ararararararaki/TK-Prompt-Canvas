const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const run = path.join(root, "test-results", "workflow-input-" + Date.now());
const data = path.join(run, "data");
const externalImage = "https://www.python.org/static/img/python-logo.png";
const tested = [];
fs.mkdirSync(run, { recursive: true });
const index = path.join(run, "character-fixture.json");
fs.writeFileSync(
  index,
  JSON.stringify([
    {
      s: "denia_(wuthering_waves)",
      n: "Denia",
      cn: "Wuthering Waves",
      aliases: ["达妮娅", "達妮婭"],
    },
  ]),
);
fs.mkdirSync(path.join(data, "characters"), { recursive: true });
fs.writeFileSync(
  path.join(data, "characters", "settings.json"),
  JSON.stringify({ version: 1, file: index }),
);

async function main() {
  const executablePath = process.env.TK_CANVAS_TEST_EXE;
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath,
    env,
    args: executablePath ? ["--tk-e2e"] : [root, "--tk-e2e"],
  });
  try {
    const win = await app.firstWindow();
    const errors = [];
    win.on("pageerror", (error) => errors.push(String(error)));
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    const native = await app.browserWindow(win);
    assert.deepEqual(
      await native.evaluate((window) => [
        window.isVisible(),
        window.isFocused(),
        window.isFocusable(),
      ]),
      [false, false, false],
    );
    const button = (name) => win.getByRole("button", { name, exact: true });
    const card = (name) => win.getByRole("article", { name, exact: true });
    const project = () => win.evaluate(() => window.__canvasRead().project);
    const pass = (name) => {
      tested.push(name);
      console.log("PASS " + name);
    };
    const drop = (target, formats) =>
      win.getByTestId(target).evaluate((el, types) => {
        const transfer = new DataTransfer();
        for (const [name, value] of Object.entries(types))
          transfer.setData(name, value);
        const area = el.getBoundingClientRect();
        el.dispatchEvent(
          new DragEvent("drop", {
            bubbles: true,
            cancelable: true,
            dataTransfer: transfer,
            clientX: area.left + 360,
            clientY: area.top + 286,
          }),
        );
      }, formats);
    const waitCards = (count) =>
      win.waitForFunction(
        (n) => window.__canvasRead().project.promptGraph.nodes.length === n,
        count,
        { timeout: 26000 },
      );
    await button("节点连线").click();
    await drop("graph-canvas", {
      "text/html":
        '<a href="https://www.python.org/"><img src="' +
        externalImage +
        '"></a>',
      "text/uri-list": "https://www.python.org/",
    });
    await win.getByRole("menuitem", { name: /^仅添加图片/ }).click();
    await waitCards(1);
    const initial = await project();
    assert(initial.assets[0].managed);
    assert.equal(initial.assets[0].metadata.provenance.source, externalImage);
    assert(
      initial.assets[0].path.startsWith(path.join(data, "library", "web")),
    );
    assert(fs.existsSync(initial.assets[0].path));
    const viewport = initial.workspace.graphViewport ?? {
      x: 68,
      y: 94,
      zoom: 1,
    };
    const raw = initial.promptGraph.nodes[0];
    assert(Math.abs(raw.x * viewport.zoom + viewport.x - 360) <= 2);
    assert(Math.abs(raw.y * viewport.zoom + viewport.y - 286) <= 2);
    pass(
      "Browser image HTML imports its image rather than the surrounding page URL",
    );
    const canvasBounds = await win.getByTestId("graph-canvas").boundingBox();
    const anchor = { x: 360, y: 286 };
    await win.mouse.move(canvasBounds.x + anchor.x, canvasBounds.y + anchor.y);
    await win.mouse.wheel(0, -120);
    await win.waitForFunction(
      (zoom) =>
        (window.__canvasRead().project.workspace.graphViewport?.zoom ?? 1) >
        zoom,
      viewport.zoom,
    );
    const zoomed = (await project()).workspace.graphViewport;
    assert(Math.abs(raw.x * zoomed.zoom + zoomed.x - anchor.x) <= 2);
    assert(Math.abs(raw.y * zoomed.zoom + zoomed.y - anchor.y) <= 2);
    await win.mouse.wheel(0, 120);
    await win.waitForFunction(
      (zoom) =>
        Math.abs(
          window.__canvasRead().project.workspace.graphViewport.zoom - zoom,
        ) < 0.001,
      viewport.zoom,
    );
    pass(
      "Plain wheel zooms in both directions around the pointer without Ctrl",
    );
    const imageCard = card("python-logo.png");
    const middlePanOn = async (target, dx, dy) => {
      const before = (await project()).workspace.graphViewport;
      const rect = await target.boundingBox();
      const x = rect.x + rect.width / 2;
      const y = rect.y + rect.height / 2;
      assert(
        await target.evaluate(
          (el, { x, y }) => el.contains(document.elementFromPoint(x, y)),
          { x, y },
        ),
      );
      await win.mouse.move(x, y);
      await win.mouse.down({ button: "middle" });
      await win.mouse.move(x + dx, y + dy, { steps: 5 });
      await win.mouse.up({ button: "middle" });
      const viewport = (await project()).workspace.graphViewport;
      assert(Math.abs(viewport.x - before.x - dx) < 0.5);
      assert(Math.abs(viewport.y - before.y - dy) < 0.5);
      assert.equal(viewport.zoom, before.zoom);
    };
    const panTargets = [
      imageCard.locator(".graph-card-head strong"),
      imageCard.getByRole("button", { name: "放大查看 python-logo.png" }),
      imageCard.getByRole("button", { name: "停用节点 python-logo.png" }),
      imageCard.locator(".graph-port-out"),
      imageCard.getByTestId("graph-card-resize"),
    ];
    const beforePan = await project();
    for (const [index, target] of panTargets.entries()) {
      await middlePanOn(target, index % 2 ? -32 : 32, index % 2 ? -18 : 18);
    }
    assert.deepEqual((await project()).promptGraph, beforePan.promptGraph);
    assert.equal(await win.getByRole("dialog").count(), 0);
    assert.equal(
      await win.getByRole("complementary", { name: "卡片详情" }).count(),
      0,
    );
    pass(
      "Middle drag pans from the card title, image, button, connector and resize handle without changing cards",
    );
    await button("放大工作流").click();
    if (
      !(await win
        .getByRole("button", { name: "资源 python-logo.png", exact: true })
        .count())
    )
      await button("显示左栏").click();
    const graphView = win.getByTestId("graph-canvas");
    const dropCanvas = await graphView.boundingBox();
    const dropOn = await imageCard.boundingBox();
    const overlap = {
      x: Math.round(dropOn.x - dropCanvas.x + 38),
      y: Math.round(dropOn.y - dropCanvas.y + 34),
    };
    const beforeDrop = (await project()).workspace.graphViewport;
    await win
      .getByRole("button", { name: "资源 python-logo.png", exact: true })
      .dragTo(graphView, {
        targetPosition: overlap,
      });
    await win.getByRole("menuitem", { name: /^仅添加图片/ }).click();
    await waitCards(2);
    const placed = (await project()).promptGraph.nodes.at(-1);
    assert.equal(placed.source.assetId, raw.source.assetId);
    assert(
      Math.abs(placed.x * beforeDrop.zoom + beforeDrop.x - overlap.x) <= 2,
    );
    assert(
      Math.abs(placed.y * beforeDrop.zoom + beforeDrop.y - overlap.y) <= 2,
    );
    assert.deepEqual((await project()).workspace.graphViewport, beforeDrop);
    await graphView.focus();
    await win.keyboard.press("Control+z");
    await waitCards(1);
    pass(
      "Dragging a project resource onto an occupied point preserves the drop coordinate and viewport",
    );
    const pendingDrops = [
      { x: raw.x + 20, y: raw.y + 30 },
      { x: raw.x + 120, y: raw.y + 90 },
    ];
    await win.evaluate((points) => {
      const assets = window.__canvasRead().project.assets.slice(0, 1);
      for (const at of points)
        window.dispatchEvent(
          new CustomEvent("canvas:offer-graph-images", {
            cancelable: true,
            detail: { assets, at },
          }),
        );
    }, pendingDrops);
    for (const at of pendingDrops) {
      await win.getByRole("menuitem", { name: /^仅添加图片/ }).click();
      const latest = (await project()).promptGraph.nodes.at(-1);
      assert.deepEqual({ x: latest.x, y: latest.y }, at);
    }
    await graphView.focus();
    await win.keyboard.press("Control+z");
    await win.keyboard.press("Control+z");
    await waitCards(1);
    pass(
      "Pending imports retain their own drop points while choosing purposes",
    );
    await button("查看全部").click();
    const initialBox = await imageCard.boundingBox();
    const corner = await imageCard
      .getByTestId("graph-card-resize")
      .boundingBox();
    await win.mouse.move(
      corner.x + corner.width / 2,
      corner.y + corner.height / 2,
    );
    await win.mouse.down();
    await win.mouse.move(
      corner.x + corner.width / 2 + 62,
      corner.y + corner.height / 2 + 44,
      { steps: 6 },
    );
    await win.mouse.up();
    const larger = (await project()).promptGraph.nodes[0];
    assert(larger.cardWidth > 272 && larger.cardHeight > 250);
    assert(
      Math.abs((await imageCard.boundingBox()).width - initialBox.width - 62) <=
        2,
    );
    await win.keyboard.press("Control+z");
    assert.equal((await project()).promptGraph.nodes[0].cardWidth, undefined);
    await button("放大查看 python-logo.png").click();
    const lightbox = win.getByRole("dialog", { name: "python-logo.png" });
    await lightbox.locator("img").evaluate((img) => img.decode());
    assert.match(
      await lightbox.locator("img").getAttribute("src"),
      /\?full=1$/,
    );
    await lightbox.getByRole("button", { name: "查看原始像素" }).click();
    await lightbox.locator('[data-actual="true"]').waitFor();
    await lightbox
      .getByRole("button", { name: "关闭面板", exact: true })
      .click();
    await lightbox.waitFor({ state: "hidden" });
    pass(
      "A real pointer resizes the image card, supports undo and opens the actual image in a zoomable preview",
    );
    await imageCard
      .getByRole("button", { name: "处理这份参考", exact: true })
      .click();
    await win.getByTestId("graph-placement").waitFor();
    await win.keyboard.press("Escape");
    await win.getByTestId("graph-placement").waitFor({ state: "hidden" });
    assert.equal((await project()).promptGraph.nodes.length, 1);
    await card("python-logo.png").click({ button: "right" });
    const menu = win.getByRole("menu", { name: "卡片操作 python-logo.png" });
    await menu.waitFor();
    assert.notEqual(
      await menu.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      ),
      "rgba(0, 0, 0, 0)",
    );
    await capture(app, win, { path: path.join(run, "card-menu.png") });
    await menu
      .getByRole("menuitem", { name: "处理这份参考", exact: true })
      .click();
    await win.getByTestId("graph-placement").waitFor();
    assert.equal((await project()).promptGraph.nodes.length, 1);
    const placementCanvas = await graphView.boundingBox();
    const placeNext = {
      x: Math.round(placementCanvas.width * 0.72),
      y: Math.round(placementCanvas.height * 0.4),
    };
    const beforePlace = (await project()).workspace.graphViewport;
    await win.mouse.move(
      placementCanvas.x + placeNext.x,
      placementCanvas.y + placeNext.y,
    );
    await win.locator(".graph-placement-preview").waitFor();
    await win.mouse.click(
      placementCanvas.x + placeNext.x,
      placementCanvas.y + placeNext.y,
    );
    await waitCards(2);
    let graph = (await project()).promptGraph;
    const source = graph.nodes.find((node) => node.id === raw.id);
    const transform = graph.nodes.find((node) => node.kind === "transform");
    assert(
      Math.abs(transform.x * beforePlace.zoom + beforePlace.x - placeNext.x) <=
        2,
    );
    assert(
      Math.abs(transform.y * beforePlace.zoom + beforePlace.y - placeNext.y) <=
        2,
    );
    assert.deepEqual((await project()).workspace.graphViewport, beforePlace);
    pass(
      "Reference processing waits for a user-chosen point, connects there without moving the viewport, and Esc cancels",
    );
    const mode = card(transform.label).getByRole("combobox", {
      name: "处理方式",
    });
    assert.equal(await mode.inputValue(), "free");
    assert.match(await mode.getAttribute("title"), /机位.*服装/);
    await mode.selectOption("composition");
    assert.equal(
      (await project()).promptGraph.nodes.find(
        (node) => node.id === transform.id,
      ).role,
      "composition",
    );
    await mode.selectOption("replacement");
    assert.equal(
      (await project()).promptGraph.nodes.find(
        (node) => node.id === transform.id,
      ).anchorId,
      source.id,
    );
    assert.deepEqual((await project()).promptGraph.edges, [
      { from: source.id, to: transform.id },
    ]);
    await imageCard
      .getByRole("button", { name: "停用节点 python-logo.png" })
      .click();
    await imageCard.locator('[title="恢复节点 · Ctrl+M"]').waitFor();
    assert.equal(await imageCard.locator(".graph-card-content").count(), 0);
    assert.equal(
      (await project()).promptGraph.nodes.find((node) => node.id === source.id)
        .disabled,
      true,
    );
    assert.equal((await project()).promptGraph.edges.length, 1);
    assert.equal(await imageCard.getAttribute("data-disabled"), "true");
    assert.equal(await win.locator('path[data-disabled="true"]').count(), 1);
    await imageCard.focus();
    await win.keyboard.press("Control+m");
    await imageCard.locator(".graph-card-content").waitFor();
    assert.equal(
      (await project()).promptGraph.nodes.find((node) => node.id === source.id)
        .disabled,
      undefined,
    );
    pass(
      "A node folds and mutes its existing wire, then Ctrl+M restores the connection",
    );
    pass(
      "One processing card switches from full extraction to composition to replacement with the same original and no extra output",
    );
    if (await button("关闭卡片详情").count())
      await button("关闭卡片详情").click();
    await button("查看全部").click();
    const a = await imageCard.boundingBox();
    const b = await card(transform.label).boundingBox();
    const beforeBox = (await project()).workspace.graphViewport;
    await win.keyboard.down("Control");
    await win.mouse.move(Math.min(a.x, b.x) - 17, Math.min(a.y, b.y) - 12);
    await win.mouse.down();
    await win.mouse.move(
      Math.max(a.x + a.width, b.x + b.width) + 13,
      Math.max(a.y + a.height, b.y + b.height) + 10,
      { steps: 8 },
    );
    await win.locator(".graph-marquee").waitFor();
    await win.mouse.up();
    await win.keyboard.up("Control");
    await win.getByRole("status").filter({ hasText: "2 个节点" }).waitFor();
    assert.equal(
      await win.locator('.graph-card[data-selected="true"]').count(),
      2,
    );
    assert.deepEqual((await project()).workspace.graphViewport, beforeBox);
    const preMove = (await project()).promptGraph;
    const head = await imageCard.locator(".graph-card-head").boundingBox();
    const center = { x: head.x + head.width / 2, y: head.y + head.height / 2 };
    await win.mouse.move(center.x, center.y);
    await win.mouse.down();
    await win.mouse.move(center.x + 35, center.y + 19, { steps: 5 });
    await win.mouse.up();
    const postMove = (await project()).promptGraph;
    assert.deepEqual(postMove.edges, preMove.edges);
    for (const node of preMove.nodes) {
      const after = postMove.nodes.find((item) => item.id === node.id);
      assert(Math.abs((after.x - node.x) * beforeBox.zoom - 35) < 1);
      assert(Math.abs((after.y - node.y) * beforeBox.zoom - 19) < 1);
    }
    await win.keyboard.press("Control+z");
    assert.deepEqual((await project()).promptGraph, preMove);
    await win.keyboard.press("Delete");
    await waitCards(0);
    await win.keyboard.press("Control+z");
    await waitCards(2);
    assert.deepEqual((await project()).promptGraph, preMove);
    pass(
      "Ctrl and a real left-button drag selects two cards, moves them together, and supports compound delete and undo",
    );
    await card(transform.label)
      .getByRole("button", { name: "添加下一步 " + transform.label })
      .click();
    await win
      .getByRole("menuitem", { name: "输出提示词", exact: true })
      .click();
    await waitCards(3);
    const output = (await project()).promptGraph.nodes.find(
      (node) => node.kind === "output",
    );
    assert(
      (await project()).promptGraph.edges.some(
        (edge) => edge.from === transform.id && edge.to === output.id,
      ),
    );
    pass("Next step creates and connects an optional output in one action");
    await button("关闭卡片详情").click();
    await button("查看全部").click();
    await card(output.label).focus();
    await win.keyboard.press("Control+d");
    await waitCards(4);
    graph = (await project()).promptGraph;
    const clone = graph.nodes.find(
      (node) => node.label === output.label + " 副本",
    );
    assert(clone);
    assert.deepEqual(
      graph.edges.filter((edge) => edge.to === clone.id),
      [{ from: transform.id, to: clone.id }],
    );
    await card(clone.label).focus();
    await win.keyboard.press("F2");
    const title = win.getByRole("textbox", { name: "卡片名称" });
    await title.fill("另一个构图输出");
    await title.press("Tab");
    await card("另一个构图输出").focus();
    await win.keyboard.press("Shift+F10");
    await win.getByRole("menu", { name: "卡片操作 另一个构图输出" }).waitFor();
    await win.keyboard.press("Escape");
    await card("另一个构图输出").focus();
    await win.keyboard.press("Delete");
    await waitCards(3);
    await win.keyboard.press("Control+z");
    await waitCards(4);
    assert(
      (await project()).promptGraph.edges.some(
        (edge) => edge.to === clone.id && edge.from === transform.id,
      ),
    );
    pass(
      "Duplicate retains inputs, F2, Shift+F10, Delete and undo work without changing scene objects",
    );
    const rejected = await win.evaluate(() =>
      window.desktop.importWebImages([
        "http://127.0.0.1/",
        "https://www.python.org/",
      ]),
    );
    assert.equal(rejected.assets.length, 0);
    assert.equal(rejected.errors.length, 2);
    pass("Local URLs and ordinary web pages are rejected");
    await button("场景排版").click();
    await drop("canvas", {
      "text/uri-list": "# copied URL\r\n" + externalImage,
    });
    await win.waitForFunction(
      () => window.__canvasRead().project.nodes.length === 1,
      null,
      { timeout: 26000 },
    );
    const final = await project();
    assert.equal(final.assets.length, 1);
    assert.equal(final.nodes[0].sourceAssetId, raw.source.assetId);
    pass(
      "Scene canvas accepts a direct image URL and reuses the managed asset",
    );
    if (process.env.TK_CANVAS_TEST_AITAG_IMAGE) {
      await button("节点连线").click();
      await drop("graph-canvas", {
        "text/uri-list": process.env.TK_CANVAS_TEST_AITAG_IMAGE,
      });
      await waitCards(5);
      await button("查看全部").click();
      await capture(app, win, { path: path.join(run, "aitag-import.png") });
      pass("AITag CDN artwork imports through the real proxy");
    }
    await button("节点连线").click();
    await button("文字").click();
    const snippet = "A steep overhead angle above a blue locker aisle.";
    const field = win.getByRole("textbox", { name: "引用文字" });
    await field.fill(snippet);
    await field.press("Tab");
    const textCard = (await project()).promptGraph.nodes.find(
      (node) => node.source?.text === snippet,
    );
    assert(textCard);
    await button("输出").click();
    const textOutput = (await project()).promptGraph.nodes
      .filter((node) => node.kind === "output")
      .at(-1);
    const target = win.locator('[data-card-id="' + textOutput.id + '"]');
    await button("关闭卡片详情").click();
    await button("查看全部").click();
    await card(textCard.label).focus();
    await win.keyboard.press("l");
    assert.equal(await target.getAttribute("data-link-target"), "true");
    await target.locator(".graph-card-content").click();
    assert(
      (await project()).promptGraph.edges.some(
        (edge) => edge.from === textCard.id && edge.to === textOutput.id,
      ),
    );
    assert.match(
      await target.locator(".graph-port-in").getAttribute("title"),
      /来源 1/,
    );
    pass(
      "L highlights valid receivers and clicking the card body connects without aiming at the port",
    );
    const line = win.locator(
      `.graph-wire-hit[data-from="${textCard.id}"][data-to="${textOutput.id}"]`,
    );
    const middle = await line.evaluate((path) => {
      const p = path
        .getPointAtLength(path.getTotalLength() / 2)
        .matrixTransform(path.getScreenCTM());
      return { x: p.x, y: p.y };
    });
    await win.mouse.click(middle.x, middle.y, { button: "right" });
    await win
      .getByRole("menuitem", { name: "断开这条连线", exact: true })
      .click();
    assert(
      !(await project()).promptGraph.edges.some(
        (edge) => edge.from === textCard.id && edge.to === textOutput.id,
      ),
    );
    const input = await target.locator(".graph-port-in").boundingBox();
    const sourceBody = await card(textCard.label)
      .locator(".graph-card-content")
      .boundingBox();
    await win.mouse.move(input.x + input.width / 2, input.y + input.height / 2);
    await win.mouse.down();
    await win.mouse.move(
      sourceBody.x + sourceBody.width / 2,
      sourceBody.y + sourceBody.height / 2,
      { steps: 8 },
    );
    await win.mouse.up();
    assert(
      (await project()).promptGraph.edges.some(
        (edge) => edge.from === textCard.id && edge.to === textOutput.id,
      ),
    );
    pass(
      "A wire can be removed by right-clicking it, then recreated by dragging from input to source",
    );
    await target.focus();
    await win.keyboard.press("Control+Enter");
    await win.waitForFunction(
      ({ id, text }) =>
        window
          .__canvasRead()
          .project.promptGraph.nodes.find((node) => node.id === id)?.result
          ?.text === text,
      { id: textOutput.id, text: snippet },
    );
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (text) => {
        globalThis.tkClipboardResult = text;
      };
    });
    await win.keyboard.press("Control+c");
    assert.equal(
      await app.evaluate(() => globalThis.tkClipboardResult),
      snippet,
    );
    pass(
      "Ctrl+Enter runs the selected output and Ctrl+C copies its actual result",
    );
    const sender = await card(textCard.label)
      .locator(".graph-port-out")
      .boundingBox();
    const empty = await win.getByTestId("graph-canvas").evaluate((el) => {
      const r = el.getBoundingClientRect();
      for (const fy of [0.8, 0.65, 0.45, 0.28])
        for (const fx of [0.78, 0.55, 0.22]) {
          const p = { x: r.left + r.width * fx, y: r.top + r.height * fy };
          if (document.elementFromPoint(p.x, p.y) === el) return p;
        }
      return null;
    });
    assert(empty);
    await win.mouse.move(
      sender.x + sender.width / 2,
      sender.y + sender.height / 2,
    );
    await win.mouse.down();
    await win.mouse.move(empty.x, empty.y, { steps: 8 });
    await win.mouse.up();
    await win
      .getByRole("menuitem", { name: "组合提示词", exact: true })
      .click();
    const branched = (await project()).promptGraph;
    assert(
      branched.nodes.some(
        (node) =>
          node.kind === "combine" &&
          branched.edges.some(
            (edge) => edge.from === textCard.id && edge.to === node.id,
          ),
      ),
    );
    pass(
      "Dropping a wire on blank space offers and creates a connected downstream branch",
    );

    const combination = branched.nodes.find((node) => node.kind === "combine");
    assert.equal(await button("关闭卡片详情").count(), 0);
    await button("查看全部").click();
    for (const extra of [textCard, combination]) {
      await win.locator(`[data-card-id="${extra.id}"] .graph-port-out`).click();
      await card(transform.label).locator(".graph-card-content").click();
    }
    const threeInputs = (await project()).promptGraph;
    assert.equal(
      threeInputs.edges.filter((edge) => edge.to === transform.id).length,
      3,
    );
    const incoming = card(transform.label).locator(".graph-port-in");
    await incoming.getByText("3 路输入").click();
    const inputMenu = win.getByRole("menu", { name: /^卡片操作 接入连线/ });
    const onlyTarget = { from: combination.id, to: transform.id };
    assert.equal(
      await inputMenu.getByRole("menuitem", { name: /^断开/ }).count(),
      3,
    );
    await inputMenu
      .getByRole("menuitem", {
        name: `断开 新人物 2 · ${combination.label}`,
        exact: true,
      })
      .click();
    const twoInputs = (await project()).promptGraph;
    assert.deepEqual(
      twoInputs.edges,
      threeInputs.edges.filter(
        (edge) => edge.from !== onlyTarget.from || edge.to !== onlyTarget.to,
      ),
    );
    assert.deepEqual(twoInputs.nodes, threeInputs.nodes);
    await win.keyboard.press("Control+z");
    assert.deepEqual((await project()).promptGraph.edges, threeInputs.edges);
    await incoming.click({ button: "right" });
    await inputMenu.waitFor();
    await win.keyboard.press("Escape");
    pass(
      "The three-input badge opens exact per-source removal, leaving unrelated routes and nodes intact; undo restores it",
    );

    if (!(await button("人物").count())) await button("切换左侧资源区").click();
    await button("人物").click();
    await win.getByLabel("人物库来源").selectOption("local");
    await win.getByLabel("搜索资源").fill("達妮婭");
    const person = button("人物 Denia");
    await person.waitFor();
    assert.equal(
      await person.locator(".character-caption strong").innerText(),
      "達妮婭",
    );
    assert.match(
      await person.locator(".character-caption small").innerText(),
      /Denia.*Wuthering Waves/,
    );
    assert(
      await person
        .locator(".character-caption")
        .evaluate((el) => el.getBoundingClientRect().height > 16),
    );
    pass(
      "A Chinese alias matches the local index and the card shows the name without a portrait or dragging",
    );

    const canvas = win.getByTestId("graph-canvas");
    const blank = await canvas.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      for (let y = 160; y < height - 70; y += 35)
        for (let x = 60; x < width - 40; x += 45)
          if (document.elementFromPoint(left + x, top + y) === element)
            return { x: left + x, y: top + y, relativeX: x, relativeY: y };
      return null;
    });
    assert(blank);
    const beforeMenu = await project();
    await win.mouse.click(blank.x, blank.y, { button: "right" });
    const canvasMenu = win.getByRole("menu", { name: "卡片操作 工作流画布" });
    await canvasMenu
      .getByRole("menuitem", { name: "输出提示词", exact: true })
      .click();
    const afterMenu = await project();
    const inserted = afterMenu.promptGraph.nodes.find(
      ({ id }) => !beforeMenu.promptGraph.nodes.some((node) => node.id === id),
    );
    assert.equal(inserted.kind, "output");
    assert.deepEqual(
      afterMenu.workspace.graphViewport,
      beforeMenu.workspace.graphViewport,
    );
    const actualView = afterMenu.workspace.graphViewport;
    assert(
      Math.abs(inserted.x * actualView.zoom + actualView.x - blank.relativeX) <
        2,
    );
    assert(
      Math.abs(inserted.y * actualView.zoom + actualView.y - blank.relativeY) <
        2,
    );
    await win.keyboard.press("Shift+F10");
    await win.getByRole("menuitem", { name: "编辑卡片", exact: true }).click();
    const properties = win.getByRole("complementary", { name: "卡片详情" });
    await properties.getByLabel("按 1536 长边选比例").selectOption("9:16");
    assert.equal(
      await properties.getByLabel("输出宽度", { exact: true }).inputValue(),
      "864",
    );
    assert.equal(
      await properties.getByLabel("输出高度", { exact: true }).inputValue(),
      "1536",
    );
    await win.getByRole("button", { name: "场景排版", exact: true }).click();
    await win.getByLabel("按 1536 长边选比例").selectOption("3:2");
    assert.deepEqual((await project()).canvas.width, 1536);
    assert.deepEqual((await project()).canvas.height, 1024);
    await button("节点连线").click();
    pass(
      "Blank canvas menu inserts at the pointer, keyboard opens node actions, and graph and scene resolutions apply immediately",
    );

    if (process.env.TK_CANVAS_TEST_SWAP_PROJECT) {
      const file = process.env.TK_CANVAS_TEST_SWAP_PROJECT;
      const copy = path.join(run, path.basename(file));
      fs.copyFileSync(file, copy, fs.constants.COPYFILE_EXCL);
      await app.evaluate(({ dialog }, filename) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [filename],
        });
        dialog.showMessageBox = async () => ({
          response: 1,
          checkboxChecked: false,
        });
      }, copy);
      await button("打开项目 Ctrl O").click();
      await win.waitForFunction(
        () => window.__canvasRead().project.name === "达妮娅 · 储物柜走廊换角",
      );
      await button("查看全部").click();
      await win.waitForFunction(
        () =>
          [...document.querySelectorAll(".graph-card img")].filter(
            (image) => image.complete && image.naturalWidth > 0,
          ).length === 2,
      );
      const swapProject = await project();
      assert.equal(
        swapProject.promptGraph.nodes.find((node) => node.kind === "output")
          .result.text,
        swapProject.promptGraph.nodes.find((node) => node.kind === "transform")
          .manual,
      );
      await capture(app, win, { path: path.join(run, "denia-swap.png") });
      pass(
        "The Denia swap project opens with source, GPU result and submitted text",
      );
    }
    await button("生图").click();
    const generation = (await project()).promptGraph.nodes.at(-1);
    assert.equal(generation.workflowId, null);
    const details = win.getByRole("complementary", { name: "卡片详情" });
    if (await details.count()) await button("关闭卡片详情").click();
    await button("查看全部").click();
    const templateButton = card(generation.label).getByRole("button", {
      name: "选择生图模板",
      exact: true,
    });
    const graphBeforePan = (await project()).promptGraph;
    await middlePanOn(templateButton, 31, 16);
    assert.deepEqual((await project()).promptGraph, graphBeforePan);
    assert.equal(await details.count(), 0);
    pass(
      "Middle drag on a generation card button pans without opening template selection",
    );
    const beforeWirePan = await project();
    const wireSource = beforeWirePan.promptGraph.nodes.find(
      (node) => node.kind === "reference" && !node.disabled,
    );
    assert(wireSource);
    const canvasRect = await graphView.boundingBox();
    const panStep = Math.min(500, Math.floor(canvasRect.width - 140));
    const panCanvas = async (dx) => {
      const fromX =
        dx < 0 ? canvasRect.x + canvasRect.width - 70 : canvasRect.x + 70;
      const midY = canvasRect.y + canvasRect.height / 2;
      await win.mouse.move(fromX, midY);
      await win.mouse.down({ button: "middle" });
      await win.mouse.move(fromX + dx, midY, { steps: 6 });
      await win.mouse.up({ button: "middle" });
    };
    for (let i = 0; i < 3; i++) await panCanvas(-panStep);
    const farInsertX = canvasRect.x + canvasRect.width / 2;
    const farInsertY = canvasRect.y + canvasRect.height / 2;
    const beforeFarInsert = await project();
    await win.mouse.click(farInsertX, farInsertY, { button: "right" });
    await win
      .getByRole("menu", { name: "卡片操作 工作流画布" })
      .getByRole("menuitem", { name: "添加处理", exact: true })
      .click();
    const afterFarInsert = await project();
    const farTarget = afterFarInsert.promptGraph.nodes.find(
      ({ id }) =>
        !beforeFarInsert.promptGraph.nodes.some((node) => node.id === id),
    );
    assert(farTarget && farTarget.kind === "transform");
    if (await details.count()) await button("关闭卡片详情").click();
    for (let i = 0; i < 3; i++) await panCanvas(panStep);
    const startPort = await win
      .locator(`[data-card-id="${wireSource.id}"] .graph-port-out`)
      .boundingBox();
    const farInitial = await win
      .locator(`[data-card-id="${farTarget.id}"]`)
      .boundingBox();
    assert(
      startPort &&
        startPort.x >= canvasRect.x &&
        startPort.x <= canvasRect.x + canvasRect.width,
      "Source out port must be visible before wire drag",
    );
    assert(
      farInitial && farInitial.x > canvasRect.x + canvasRect.width,
      "Target node must start off-screen to the right",
    );
    const vpBeforeWire = (await project()).workspace.graphViewport;
    await win.mouse.move(
      startPort.x + startPort.width / 2,
      startPort.y + startPort.height / 2,
    );
    await win.mouse.down();
    await win.mouse.move(
      canvasRect.x + canvasRect.width - 12,
      canvasRect.y + canvasRect.height / 2,
      { steps: 8 },
    );
    await win.waitForFunction(
      (targetId) => {
        const host = document
          .querySelector('[data-testid="graph-canvas"]')
          ?.getBoundingClientRect();
        const el = document
          .querySelector(`[data-card-id="${targetId}"]`)
          ?.getBoundingClientRect();
        return (
          !!host &&
          !!el &&
          el.left >= host.left + 80 &&
          el.left + el.width * 0.5 <= host.right - 40
        );
      },
      farTarget.id,
      { polling: 50, timeout: 8000 },
    );
    // Pull pointer out of the edge zone to halt auto-pan, then drop onto the visible card.
    await win.mouse.move(
      canvasRect.x + canvasRect.width / 2,
      canvasRect.y + canvasRect.height / 2,
    );
    const farVisible = await win
      .locator(`[data-card-id="${farTarget.id}"]`)
      .boundingBox();
    assert(
      farVisible &&
        farVisible.x >= canvasRect.x &&
        farVisible.x + farVisible.width / 2 <= canvasRect.x + canvasRect.width,
      "Target card must remain inside canvas after pulling pointer out of edge zone",
    );
    await win.mouse.move(
      farVisible.x + farVisible.width / 2,
      farVisible.y + farVisible.height / 2,
    );
    await win.mouse.up();
    const afterWirePan = await project();
    assert(
      afterWirePan.workspace.graphViewport.x < vpBeforeWire.x - 100,
      "Dragging a wire to the right edge must pan the viewport left",
    );
    assert(
      afterWirePan.promptGraph.edges.some(
        (edge) => edge.from === wireSource.id && edge.to === farTarget.id,
      ),
      "Edge auto-pan wire drag must connect the distant off-screen node in one drag",
    );
    pass(
      "Dragging a wire near the canvas edge auto-pans the viewport and connects an off-screen node in one drag",
    );
    assert.deepEqual(errors, []);
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify({ tested, errors }, null, 2),
    );
    console.log(run);
  } finally {
    await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
