// Isolated ComfyUI protocol fixture: no model/GPU host and no real user queue is touched.
const { _electron } = require("playwright");
const { emptyProject, makeNode } = require("../desktop/shared/model");
const { writeProject } = require("../desktop/electron/persistence");
const capture = require("./test-capture.cjs");
const http = require("node:http"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "generation-" + Date.now());
fs.mkdirSync(run, { recursive: true });
let app, win, server;
const checks = [],
  errors = [];
let submissions = 0,
  completed = false,
  body;
(async () => {
  const png = await sharp({
    create: { width: 192, height: 128, channels: 3, background: "#8b9b79" },
  })
    .png()
    .toBuffer();
  const info = {
    FixtureTextImage: {
      input: {
        required: { text: ["STRING"], width: ["INT"], height: ["INT"] },
      },
      output: ["IMAGE"],
    },
    SaveImage: {
      input: { required: { images: ["IMAGE"] } },
      output: [],
      output_node: true,
    },
  };
  server = http.createServer(async (req, res) => {
    const route = new URL(req.url, "http://127.0.0.1").pathname;
    let value = {};
    if (route === "/object_info") value = info;
    else if (route === "/anima/panel_scan/list") value = { files: [] };
    else if (route === "/anima/meta") value = {};
    else if (route === "/system_stats")
      value = { system: { comfyui_version: "0.42.4" } };
    else if (route === "/prompt") {
      submissions++;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      body = JSON.parse(Buffer.concat(chunks));
      value = { prompt_id: "fixture-job" };
      setTimeout(() => (completed = true), 1300);
    } else if (route === "/queue")
      value = {
        queue_pending: completed ? [] : [[0, "fixture-job"]],
        queue_running: [],
      };
    else if (route === "/history/fixture-job")
      value = completed
        ? {
            "fixture-job": {
              status: { status_str: "success" },
              outputs: {
                2: {
                  images: [
                    { filename: "fixture.png", subfolder: "", type: "output" },
                  ],
                },
              },
            },
          }
        : {};
    else if (route === "/view") {
      res.setHeader("Content-Type", "image/png");
      res.end(png);
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify(value));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = "http://127.0.0.1:" + server.address().port;
  const file = path.join(run, "fixture-api.json");
  fs.writeFileSync(
    file,
    JSON.stringify({
      1: {
        class_type: "FixtureTextImage",
        inputs: { text: "before", width: 512, height: 512 },
        _meta: { title: "positive encode" },
      },
      2: { class_type: "SaveImage", inputs: { images: ["1", 0] } },
    }),
  );
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  const project = emptyProject();
  project.nodes = [
    makeNode({ kind: "prompt", description: "审核后的真实输入参数" }),
  ];
  fs.mkdirSync(env.TK_CANVAS_DATA, { recursive: true });
  writeProject(path.join(env.TK_CANVAS_DATA, "recovery.tkcanvas"), project);
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.TK_CANVAS_TEST_EXE;
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => errors.push(String(e)));
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await win
    .getByRole("button", { name: "生成工作室与 LoRA", exact: true })
    .click();
  await win
    .getByRole("textbox", { name: "ComfyUI 地址", exact: true })
    .fill(url);
  await win.getByRole("button", { name: "连接与刷新", exact: true }).click();
  await win.getByText("ComfyUI 0.42.4", { exact: true }).waitFor();
  await win
    .getByRole("button", { name: "工作流与提交预览", exact: true })
    .click();
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, file);
  await win.getByRole("button", { name: "导入 API JSON", exact: true }).click();
  await win.getByRole("button", { name: "生成提交预览", exact: true }).click();
  await win.locator(".workflow-plan-status").waitFor();
  assert.equal(submissions, 0);
  assert(
    await win
      .getByRole("button", { name: "确认发送到 ComfyUI", exact: true })
      .isDisabled(),
  );
  checks.push("Preview does not submit; confirmation is required");
  await win
    .getByRole("checkbox", { name: "已核对工作流和 LoRA", exact: true })
    .check();
  await win
    .getByRole("button", { name: "确认发送到 ComfyUI", exact: true })
    .click();
  await win
    .getByRole("button", { name: "回收 1 张到画布", exact: true })
    .waitFor({ timeout: 20000 });
  assert.equal(submissions, 1);
  assert.equal(body.prompt["1"].inputs.text, "审核后的真实输入参数");
  await capture(app, win, { path: path.join(run, "confirmed-job.png") });
  await win
    .getByRole("button", { name: "回收 1 张到画布", exact: true })
    .click();
  await win.waitForFunction(
    () => window.__canvasRead().project.nodes.length === 2,
  );
  const asset = await win.evaluate(() =>
    window.__canvasRead().project.assets.at(-1),
  );
  assert.equal(asset.managed, true);
  assert(fs.readFileSync(asset.path).equals(png));
  checks.push(
    "Single confirmed submission, job polling, byte-preserving managed result collection",
  );
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  await win.keyboard.press("Control+z");
  assert.equal(
    await win.evaluate(() => window.__canvasRead().project.nodes.length),
    1,
  );
  checks.push("Collected image is an editable scene object with undo");
  const button = (name) => win.getByRole("button", { name, exact: true });
  await button("节点连线").click();
  await button("文字").click();
  const line = "A green train approaching a foggy station.";
  await win.getByRole("textbox", { name: "引用文字", exact: true }).fill(line);
  await win
    .getByRole("textbox", { name: "引用文字", exact: true })
    .press("Tab");
  const graphSource = await win.evaluate(() =>
    window
      .__canvasRead()
      .project.promptGraph.nodes.find(
        (node) => node.kind === "reference" && node.source.kind === "text",
      ),
  );
  await button("关闭卡片详情").click();
  await button("查看全部").click();
  await button("添加下一步 " + graphSource.label).click();
  await win.getByRole("menuitem", { name: "生图", exact: true }).click();
  const card = win.getByRole("region", { name: "生图节点设置" });
  await card.getByLabel("节点生图模板").waitFor();
  assert(await card.getByLabel("节点生图模板").inputValue());
  await card.getByRole("button", { name: "预览生图提交", exact: true }).click();
  const review = card.getByRole("region", { name: "节点生图预览" });
  await review.waitFor();
  assert.equal(await review.getByLabel("节点提交提示词").inputValue(), line);
  assert.equal(submissions, 1);
  await capture(app, win, { path: path.join(run, "node-preview.png") });
  await review
    .getByRole("button", { name: "确认发送到 ComfyUI", exact: true })
    .click();
  await card
    .getByRole("button", { name: "回收 1 张到画布", exact: true })
    .waitFor();
  assert.equal(submissions, 2);
  assert.equal(body.prompt["1"].inputs.text, line);
  assert.equal(body.prompt["1"].inputs.width, 1536);
  const graphProject = await win.evaluate(() => window.__canvasRead().project);
  const generation = graphProject.promptGraph.nodes.find(
    (node) => node.kind === "output" && node.workflowId,
  );
  assert(generation.jobId);
  assert(
    graphProject.promptGraph.edges.some(
      (edge) => edge.from === graphSource.id && edge.to === generation.id,
    ),
  );
  await card
    .getByRole("button", { name: "回收 1 张到画布", exact: true })
    .click();
  await win.waitForFunction(
    () =>
      window
        .__canvasRead()
        .project.promptGraph.nodes.filter(
          (n) => n.kind === "reference" && n.source.kind === "image",
        ).length === 1,
  );
  checks.push(
    "A connected canvas generation node previews, confirms, submits and collects without switching views",
  );
  assert.deepEqual(errors, []);
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  server = null;
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify({ checks, errors, run }, null, 2),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "failure.txt"), String(e.stack || e));
  if (win)
    await capture(app, win, { path: path.join(run, "failure.png") }).catch(
      () => {},
    );
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  if (server) {
    server.closeAllConnections();
    server.close();
  }
  process.exitCode = 1;
});
