// Optional paid-network smoke check. Explicit opt-in, public two-adult test photo only.
// https://github.com/ultralytics/yolov5/blob/master/data/images/zidane.jpg
const fs = require("node:fs"),
  assert = require("node:assert/strict"),
  path = require("node:path");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");
const { AssetRegistry } = require("../desktop/electron/assets.js");
const { writeProject } = require("../desktop/electron/persistence.js");
const { emptyProject } = require("../desktop/shared/model.js");
const { createGraphNode } = require("../desktop/shared/prompt-graph.js");
async function main() {
  const root = path.resolve(__dirname, ".."),
    file = path.join(root, "test-results", "stage-two-adults.jpg");
  assert.equal(
    require("node:crypto")
      .createHash("sha256")
      .update(fs.readFileSync(file))
      .digest("hex"),
    "356dad2107bb0254e4e4a81bc1d9c7140043e88569d546e5b404b19bffa77d0a",
  );
  const { source, transport, provider, model, sessionHeader, reasoningEffort } =
    JSON.parse(
      fs.readFileSync(
        path.join(process.env.TK_CANVAS_LIVE_DATA, "ai", "settings.json"),
        "utf8",
      ),
    );
  assert.equal(source, "dsh");
  assert.equal(transport, "api");
  assert.equal(provider, "opencode-go");
  assert.equal(model, "gemini-4-argon");
  const run = fs.mkdtempSync(path.join(root, "test-results", "stage-live-")),
    data = path.join(run, "data");
  console.log(run, provider, model);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "ai", "settings.json"),
    JSON.stringify({
      source,
      transport,
      provider,
      model,
      sessionHeader,
      reasoningEffort,
    }),
    { flag: "wx" },
  );
  const p = emptyProject(),
    img = await new AssetRegistry(data).register(file);
  p.assets = [img];
  p.workspace.editorView = "workflow";
  const ref = (name, source) => ({
    ...createGraphNode("reference", 30, 60),
    label: name,
    source,
  });
  const anchor = ref("双人构图", { kind: "image", assetId: img.id });
  const right = ref("角色乙", {
    kind: "text",
    text: "An adult man with vivid red hair and round black glasses.",
  });
  const left = ref("角色甲", {
    kind: "text",
    text: "An adult man with silver hair and a violet scarf.",
  });
  const group = {
    ...createGraphNode("transform", 320, 80),
    label: "双人定位测试",
    role: "free",
    promptOptions: { wd14: false, skill: "caption", correctBindings: true },
  };
  p.promptGraph = {
    nodes: [anchor, right, left, group],
    edges: [
      { from: anchor.id, to: group.id },
      { from: right.id, to: group.id, purpose: "identity", slot: "character" },
      { from: left.id, to: group.id, purpose: "identity", slot: "character" },
    ],
  };
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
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
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setContentSize(1660, 1020),
    );
    await win
      .getByLabel("本次要求", { exact: true })
      .fill(
        "Two men in suits, keep the original camera angle and the relative heights. Include the specified accessories. Keep this caption short.",
      );
    for (const [name, x] of [
      ["乙", 0.737],
      ["甲", 0.299],
    ]) {
      await win.getByLabel("在主图定位 角色" + name).click();
      const pin = win.locator(".stage-pins.picking"),
        rect = await pin.boundingBox();
      await pin.click({
        position: {
          x: rect.width * x,
          y: rect.height * (name === "乙" ? 0.22 : 0.46),
        },
      });
    }
    const graph = async () =>
      win.evaluate(() => window.__canvasRead().project.promptGraph);
    assert.deepEqual(
      (await graph()).edges.map((e) => e.replaceTarget),
      [undefined, "右侧", "左侧"],
    );
    await capture(app, win, { path: path.join(run, "pins.png") });
    await win.getByRole("button", { name: "生成提示词", exact: true }).click();
    await win.waitForFunction(
      () => {
        const n = window
          .__canvasRead()
          .project.promptGraph.nodes.find((n) => n.kind === "transform");
        return (
          n.result?.text ||
          n.lastFailure ||
          document
            .querySelector(".puzzle-track-foot")
            ?.innerText.includes("失败")
        );
      },
      null,
      { timeout: 220000 },
    );
    const result = (await graph()).nodes.find((n) => n.id === group.id);
    assert(result.result?.text, result.lastFailure?.message);
    console.log(result.result.text);
    const pieces = result.result.text
      .toLowerCase()
      .split(/on the left of the frame,/i);
    assert.match(pieces[0], /on the right of the frame,/);
    assert.match(pieces[0], /red/);
    assert.match(pieces[0], /glasses/);
    assert.match(pieces[1], /silver/);
    assert.match(pieces[1], /scarf/);
    console.log(
      "PASS reversed input order, both identities and four distinguishing features",
    );
  } finally {
    if (win)
      await capture(app, win, { path: path.join(run, "result.png") }).catch(
        () => {},
      );
    await app.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
