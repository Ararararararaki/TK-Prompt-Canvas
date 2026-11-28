const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { _electron } = require("playwright");
const sharp = require("sharp");
const { AssetRegistry } = require("../desktop/electron/assets.js");
const { writeProject } = require("../desktop/electron/persistence.js");
const { emptyProject } = require("../desktop/shared/model.js");
const { createGraphNode } = require("../desktop/shared/prompt-graph.js");
const capture = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const run = fs.mkdtempSync(path.join(root, "test-results", "dsh-agent-"));
const home = process.env.TK_CANVAS_DSH_HOME;
const wdModel = process.env.TK_CANVAS_WD_MODEL;
const exe = process.env.TK_CANVAS_TEST_EXE;
const url = process.env.TK_CANVAS_DSH_URL || "http://127.0.0.1:3080";
const data = path.join(run, "data");
const report = { run, checks: [] };

function artifacts() {
  const dirs = ["sessions", "storages/session_projcache/sessions"];
  return dirs
    .flatMap((dir) =>
      fs
        .readdirSync(path.join(home, dir), {
          recursive: true,
          withFileTypes: true,
        })
        .filter(({ name }) => name.startsWith("tk-canvas-agent-"))
        .map(({ parentPath, name }) => path.join(parentPath, name)),
    )
    .sort();
}

async function main() {
  assert(
    home && wdModel && fs.existsSync(wdModel),
    "Supply DSH home and WD14 model",
  );
  const status = await fetch(url + "/tk-annotate/agent");
  assert.equal((await status.json()).conversationStorage, "memory");
  const baseline = artifacts();
  const provider = "opencode-go";
  const model = "deepseek-v4.1-flash";
  const source = path.join(run, "geometry.png");
  await sharp(
    Buffer.from(
      '<svg width="720" height="480"><rect width="720" height="480" fill="#f5e8ce"/><circle cx="190" cy="235" r="136" fill="#c5483f"/><rect x="410" y="105" width="225" height="285" fill="#3872a5"/></svg>',
    ),
  )
    .png()
    .toFile(source);
  const asset = await new AssetRegistry(data).register(source);
  const ref = {
    ...createGraphNode("reference", 55, 75),
    label: "几何测试图",
    source: { kind: "image", assetId: asset.id },
  };
  const node = {
    ...createGraphNode("transform", 400, 75),
    label: "几何图分析",
  };
  const project = emptyProject();
  project.assets = [asset];
  project.workspace.editorView = "workflow";
  project.promptGraph = {
    nodes: [ref, node],
    edges: [{ from: ref.id, to: node.id }],
  };
  writeProject(path.join(data, "recovery.tkcanvas"), project);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  const settings = path.join(data, "ai", "settings.json");
  fs.writeFileSync(
    settings,
    JSON.stringify({
      source: "dsh",
      transport: "bridge",
      bridgeUrl: url,
      provider,
      model,
      wdModel,
      modelDirs: [path.dirname(wdModel)],
    }),
  );
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  try {
    const win = await app.firstWindow();
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    const native = await app.browserWindow(win);
    assert.deepEqual(
      await native.evaluate((w) => [
        w.isVisible(),
        w.isFocused(),
        w.isFocusable(),
      ]),
      [false, false, false],
    );
    const card = win.locator('[data-card-id="' + node.id + '"]');
    await card.getByRole("button", { name: "生成本步词", exact: true }).click();
    await win.waitForFunction(
      (id) => {
        const node = window
          .__canvasRead()
          .project.promptGraph.nodes.find((item) => item.id === id);
        return (
          !!node.result?.text ||
          !!document.querySelector(
            '[data-card-id="' + id + '"] .graph-card-state.graph-error',
          )
        );
      },
      node.id,
      { timeout: 190000 },
    );
    const result = await win.evaluate(
      (id) =>
        window
          .__canvasRead()
          .project.promptGraph.nodes.find((item) => item.id === id).result,
      node.id,
    );
    if (!result?.text)
      throw Error(
        await card.locator(".graph-card-state.graph-error").textContent(),
      );
    assert.match(result.text, /red/i);
    assert.match(result.text, /blue/i);
    assert(result.wd14?.length);
    assert.deepEqual(artifacts(), baseline);
    report.checks.push("画布完整提取经过实际 WD14 和 DSH Agent");
    report.graph = result.text;

    const refCard = win.locator('[data-card-id="' + ref.id + '"]');
    await refCard.locator(".graph-card-head").click({ button: "right" });
    await win.getByRole("menuitem", { name: "快速反推", exact: true }).click();
    const quick = win.getByRole("dialog", {
      name: "图片快速反推",
      exact: true,
    });
    await quick
      .getByRole("button", { name: "生成提示词", exact: true })
      .click();
    const field = quick.getByLabel("生成结果");
    await field.or(quick.getByRole("alert")).waitFor({ timeout: 190000 });
    if (!(await field.count()))
      throw Error(await quick.getByRole("alert").textContent());
    report.quick = await field.inputValue();
    assert.match(report.quick, /red/i);
    assert.match(report.quick, /blue/i);
    assert.deepEqual(artifacts(), baseline);
    report.checks.push("右键快速反推再次通过 DSH Agent");
    await capture(app, win, { path: path.join(run, "ui.png") });
  } finally {
    await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
  }

  const failed = await fetch(url + "/tk-annotate/agent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "agent",
      provider: "tk-agent-unknown-provider-for-test",
      model,
      prompt: "Describe the geometry.",
      images: [
        { mediaType: "image/png", data: fs.readFileSync(source, "base64") },
      ],
    }),
    signal: AbortSignal.timeout(20000),
  });
  assert.match(await failed.text(), /"error":/);
  assert.deepEqual(artifacts(), baseline);
  report.checks.push("宿主执行失败后无新增会话或摘要缓存");
}

main()
  .catch((error) => {
    report.error = String(error.stack || error);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(JSON.stringify(report));
  });
