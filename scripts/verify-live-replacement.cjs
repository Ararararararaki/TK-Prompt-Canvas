const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { _electron } = require("playwright");
const { writeProject } = require("../desktop/electron/persistence.js");
const capture = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const source = process.env.TK_CANVAS_LIVE_DATA;
const match = process.env.TK_CANVAS_LIVE_IMAGE;
assert(source && match, "Provide TK_CANVAS_LIVE_DATA and TK_CANVAS_LIVE_IMAGE");
const build = process.env.TK_CANVAS_TEST_EXE;
const run = path.join(root, "test-results", "live-replacement-" + Date.now());
const data = path.join(run, "data");
fs.mkdirSync(path.join(data, "ai"), { recursive: true });
const original = path.join(source, "recovery.tkcanvas");
const db = new DatabaseSync(original, { readOnly: true });
let project;
try {
  project = db
    .prepare("SELECT document FROM revisions ORDER BY id DESC LIMIT 20")
    .all()
    .map(({ document }) => JSON.parse(document))
    .find((entry) =>
      entry.promptGraph?.nodes.some(
        (node) => node.role === "replacement" && node.label.includes(match),
      ),
    );
} finally {
  db.close();
}
assert(project, "The matching replacement card was not found");
const card = project.promptGraph.nodes.find(
  (node) => node.role === "replacement" && node.label.includes(match),
);
const originalNode = project.promptGraph.nodes.find(
  (node) => node.id === card.anchorId,
);
const characterNode = project.promptGraph.nodes.find(
  (node) => node.id === card.identityId,
);
assert.equal(originalNode?.source?.kind, "image");
assert.equal(characterNode?.source?.kind, "character");
const asset = project.assets.find(
  (entry) => entry.id === originalNode.source.assetId,
);
assert(
  asset && fs.existsSync(asset.path),
  "The original image must be available",
);
const ids = new Set([card.id, originalNode.id, characterNode.id]);
const rootGraph = project.promptGraph;
project = {
  ...project,
  nodes: [],
  regions: [],
  assets: [asset],
  promptGraph: {
    nodes: [
      { ...originalNode, x: 70, y: 100, disabled: undefined },
      { ...characterNode, x: 70, y: 420, disabled: undefined },
      {
        ...card,
        x: 440,
        y: 130,
        result: undefined,
        manual: undefined,
        disabled: undefined,
      },
    ],
    edges: rootGraph.edges.filter(
      ({ from, to }) => ids.has(from) && ids.has(to),
    ),
  },
  workspace: {
    ...project.workspace,
    editorView: "workflow",
    quickPromptCharacter: characterNode.source.character,
    graphViewport: { x: 30, y: 24, zoom: 1 },
  },
};
writeProject(path.join(data, "recovery.tkcanvas"), project);
const settings = path.join(source, "ai/settings.json");
const stored = JSON.parse(fs.readFileSync(settings, "utf8"));
assert.equal(
  stored.source,
  "dsh",
  "This real test expects a read-only static connection",
);
fs.copyFileSync(
  settings,
  path.join(data, "ai/settings.json"),
  fs.constants.COPYFILE_EXCL,
);

async function main() {
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath: build,
    args: build ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  const outputs = [];
  let win;
  try {
    win = await app.firstWindow();
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    const focused = await (
      await app.browserWindow(win)
    ).evaluate(
      (window) =>
        window.isVisible() || window.isFocused() || window.isFocusable(),
    );
    assert.equal(focused, false);
    const transform = win.locator('[data-card-id="' + card.id + '"]');
    const clickTime = Date.now();
    await transform
      .getByRole("button", { name: "生成本步词", exact: true })
      .click();
    const read = () => win.evaluate(() => window.__canvasRead().project);
    await win.waitForFunction(
      (id) => {
        const node = window
          .__canvasRead()
          .project.promptGraph.nodes.find((entry) => entry.id === id);
        return (
          !!node.result?.text ||
          !!document.querySelector(
            '[data-card-id="' + id + '"] .graph-card-state.graph-error',
          )
        );
      },
      card.id,
      { timeout: 195000 },
    );
    const result = (await read()).promptGraph.nodes.find(
      (node) => node.id === card.id,
    ).result;
    const failure = result
      ? ""
      : await transform.locator(".graph-card-state.graph-error").textContent();
    outputs.push({
      flow: "graph",
      seconds: (Date.now() - clickTime) / 1000,
      result,
      failure,
    });
    if (result && process.env.TK_CANVAS_LIVE_QUICK === "1") {
      const reference = win.locator('[data-card-id="' + originalNode.id + '"]');
      await reference.locator(".graph-card-head").click({ button: "right" });
      await win.getByRole("menuitem", { name: "换人物", exact: true }).click();
      const quick = win.getByRole("dialog", {
        name: "图片快速反推",
        exact: true,
      });
      await quick
        .getByText(characterNode.source.character.name, { exact: true })
        .waitFor();
      await quick
        .getByRole("button", { name: "生成提示词", exact: true })
        .click();
      await Promise.race([
        quick.getByLabel("生成结果").waitFor({ timeout: 195000 }),
        quick.getByRole("alert").waitFor({ timeout: 195000 }),
      ]);
      const resultField = quick.getByLabel("生成结果");
      const text = (await resultField.count())
        ? await resultField.inputValue()
        : "";
      outputs.push({
        flow: "quick",
        text,
        failure: text ? "" : await quick.getByRole("alert").textContent(),
      });
    }
    await capture(app, win, { path: path.join(run, "ui.png") });
    const sourceResult = outputs[0].result;
    const tag = characterNode.source.character.id;
    assert(
      sourceResult?.text.includes(tag),
      outputs[0].failure || "Missing final character name",
    );
    assert(sourceResult.wd14?.length, "Missing actual WD14 evidence");
    if (outputs[1])
      assert(
        outputs[1].text.includes(tag),
        outputs[1].failure || "Missing quick character name",
      );
  } finally {
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify(
        {
          provider: stored.provider,
          model: stored.model,
          source: asset.name,
          outputs,
        },
        null,
        2,
      ),
    );
    console.log(run);
    await app.close();
  }
}
main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
