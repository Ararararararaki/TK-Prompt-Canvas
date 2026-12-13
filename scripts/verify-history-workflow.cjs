const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { _electron } = require("playwright");
const { writeProject } = require("../desktop/electron/persistence");
const { emptyProject } = require("../desktop/shared/model");
const capture = require("./test-capture.cjs");

async function main() {
  const archive = process.argv[2];
  assert(archive, "Provide a read-only ComfyUI history JSON snapshot");
  const host = "http://127.0.0.1:8188";
  const snapshot = JSON.parse(await fs.readFile(archive, "utf8"));
  const [[promptId, entry]] = Object.entries(snapshot);
  const graph = entry.prompt[2];
  const frontend = entry.prompt[3].extra_pnginfo.workflow;
  const outputs = entry.prompt[4];
  const live = await fetch(host + "/object_info", {
    signal: AbortSignal.timeout(12000),
  });
  assert(live.ok);
  const schemas = await live.json();
  const info = Object.fromEntries(
    [...new Set(Object.values(graph).map((node) => node.class_type))].map(
      (kind) => [kind, schemas[kind]],
    ),
  );
  const run = path.resolve(
    __dirname,
    "../test-results/history-workflow-" + Date.now(),
  );
  const data = path.join(run, "data");
  await fs.mkdir(data, { recursive: true });
  const submissions = [];
  const server = http.createServer(async (req, res) => {
    const route = new URL(req.url, "http://127.0.0.1").pathname;
    let result = {};
    if (route === "/object_info") result = info;
    if (["/history", `/history/${promptId}`].includes(route)) result = snapshot;
    if (route === "/queue") result = { queue_pending: [], queue_running: [] };
    if (req.method === "POST" && route === "/prompt") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      submissions.push(JSON.parse(Buffer.concat(chunks)));
      result = { prompt_id: "fixture-history-replay" };
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(result));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  const project = emptyProject();
  project.generation.seed = 42;
  project.generation.loraStack = [
    {
      path: "unrelated.safetensors",
      weight: 0.8,
      clipWeight: 0.9,
      enabled: true,
    },
  ];
  project.generation.negativePrompt =
    "This must not replace the original negative.";
  project.generation.parameters = { steps: 5, width: 640, height: 640, cfg: 1 };
  writeProject(path.join(data, "recovery.tkcanvas"), project);
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const executablePath = process.env.TK_CANVAS_TEST_EXE;
  let app, win;
  try {
    app = await _electron.launch({
      executablePath,
      args: executablePath
        ? ["--tk-e2e"]
        : [path.resolve(__dirname, ".."), "--tk-e2e"],
      env,
    });
    win = await app.firstWindow();
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    assert.deepEqual(
      await (
        await app.browserWindow(win)
      ).evaluate((w) => [w.isVisible(), w.isFocused(), w.isFocusable()]),
      [false, false, false],
    );
    await win.evaluate((url) => window.desktop.comfyUrl(url), url);
    const button = (name) => win.getByRole("button", { name, exact: true });
    await button("节点连线").click();
    await button("生图").click();
    const panel = win.getByRole("region", { name: "生图节点设置" });
    await panel.getByRole("button", { name: "读取最近出图" }).click();
    const picker = panel.getByLabel("节点生图模板");
    await picker
      .locator("option")
      .filter({ hasText: /完整历史.*\.png/ })
      .waitFor({ state: "attached" });
    const workflowId = await picker.inputValue();
    assert(workflowId);
    await win.getByText("可直接按原历史复跑", { exact: true }).waitFor();
    assert.equal(await win.getByLabel("输出宽度", { exact: true }).count(), 0);
    const loaded = await win.evaluate(
      (id) => window.desktop.generationLoad(id),
      workflowId,
    );
    assert.deepEqual(loaded.graph, graph);
    assert.deepEqual(loaded.history.frontend, frontend);
    assert.deepEqual(loaded.history.outputs, outputs);

    await panel.getByRole("button", { name: "预览生图提交" }).click();
    const preview = panel.getByRole("region", { name: "节点生图预览" });
    await preview
      .getByText("完整复跑 · 原提示词与原参数", { exact: true })
      .waitFor();
    assert.deepEqual(
      await preview.locator(".graph-error").allTextContents(),
      [],
    );
    assert.equal(submissions.length, 0);
    await capture(app, win, {
      path: path.join(run, "history-node-preview.png"),
    });
    await preview.getByRole("button", { name: "确认发送到 ComfyUI" }).click();
    await preview.waitFor({ state: "hidden" });
    assert.equal(submissions.length, 1);
    assert.deepEqual(submissions[0].prompt, graph);
    assert.deepEqual(
      submissions[0].extra_data.extra_pnginfo.workflow,
      frontend,
    );
    assert.deepEqual(submissions[0].partial_execution_targets, outputs);

    await button("关闭卡片详情").click();
    await button("文字").click();
    const caption =
      "An overgrown greenhouse with glass reflecting the afternoon sky.";
    const textInput = win.getByRole("textbox", {
      name: "引用文字",
      exact: true,
    });
    await textInput.fill(caption);
    await textInput.press("Tab");
    const source = await win.evaluate(() =>
      window
        .__canvasRead()
        .project.promptGraph.nodes.find(
          (item) => item.kind === "reference" && item.source.kind === "text",
        ),
    );
    await button("关闭卡片详情").click();
    await button("查看全部").click();
    await button("添加下一步 " + source.label).click();
    await win.getByRole("menuitem", { name: "生图", exact: true }).click();
    await picker.selectOption(workflowId);
    await panel.getByRole("button", { name: "预览生图提交" }).click();
    await preview
      .getByText("完整历史 · 只换正向提示词", { exact: true })
      .waitFor();
    assert.equal(
      await preview.getByLabel("节点提交提示词").inputValue(),
      caption,
    );
    assert.deepEqual(
      await preview.locator(".graph-error").allTextContents(),
      [],
    );
    await preview.getByRole("button", { name: "确认发送到 ComfyUI" }).click();
    await preview.waitFor({ state: "hidden" });
    assert.equal(submissions.length, 2);
    const changed = submissions[1];
    assert.deepEqual(changed.partial_execution_targets, outputs);
    const compare = structuredClone(changed.prompt);
    const [id, encoder] = Object.entries(compare).find(
      ([, node]) =>
        node.class_type === "CLIPTextEncode" && node.inputs.text === caption,
    );
    encoder.inputs.text = graph[id].inputs.text;
    assert.deepEqual(compare, graph);
    const report = {
      promptId,
      workflowId,
      checks: 3,
      originalNodes: Object.keys(graph).length,
      frontendNodes: frontend.nodes.length,
      outputs,
      textOverride: id + ".text",
      package: executablePath,
      run,
    };
    await fs.writeFile(
      path.join(run, "results.json"),
      JSON.stringify(report, null, 2),
    );
    console.log(report);
  } catch (error) {
    if (win)
      await capture(app, win, { path: path.join(run, "failure.png") }).catch(
        () => {},
      );
    throw error;
  } finally {
    await app?.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
