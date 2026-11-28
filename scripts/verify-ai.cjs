const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "ai-" + Date.now());
fs.mkdirSync(run, { recursive: true });
let app, win;
const checks = [],
  errors = [];
(async () => {
  const image = path.join(run, "blue-fixture.png");
  await sharp({
    create: { width: 480, height: 320, channels: 3, background: "#657c89" },
  })
    .png()
    .toFile(image);
  const env = { ...process.env, TK_CANVAS_DATA: path.join(run, "data") };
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
  await app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [file],
    });
  }, image);
  await win.getByRole("button", { name: "导入本地图片", exact: true }).click();
  await win.waitForFunction(
    () => window.__canvasRead().project.nodes.length === 1,
  );
  await win.getByRole("button", { name: "AI 描述助手", exact: true }).click();
  await win
    .getByRole("combobox", { name: "WD14 模型", exact: true })
    .selectOption({ label: "wd-v1-4-moat-tagger-v2 · 311 MB" });
  await win.getByRole("button", { name: "开始打标", exact: true }).click();
  await win.getByTestId("ai-result").waitFor({ timeout: 60000 });
  assert(
    (await win.getByTestId("ai-result").textContent()).includes(
      "CPUExecutionProvider",
    ),
  );
  checks.push("Real local ONNX inference, progress and review");
  await win
    .getByRole("button", { name: "选择可应用候选", exact: true })
    .click();
  await win.getByRole("button", { name: "应用 1 条描述", exact: true }).click();
  const description = await win.evaluate(
    () => window.__canvasRead().project.nodes[0].description,
  );
  assert(description.includes("background"));
  await win.screenshot({ path: path.join(run, "wd14-review.png") });
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  await win.keyboard.press("Control+z");
  assert.equal(
    await win.evaluate(
      () => window.__canvasRead().project.nodes[0].description,
    ),
    "",
  );
  checks.push("Candidate apply uses normal scene command and single undo");
  await win.getByRole("button", { name: "AI 描述助手", exact: true }).click();
  await win.getByRole("button", { name: "视觉反推", exact: true }).click();
  await win.getByRole("button", { name: "检测连接", exact: true }).click();
  await win
    .getByRole("status")
    .filter({ hasText: "连接有效" })
    .waitFor({ timeout: 30000 });
  checks.push("Read-only DSH connection reuse and real model catalog");
  await win.screenshot({ path: path.join(run, "llm-connection.png") });
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  assert.deepEqual(errors, []);
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify({ checks, errors, run }, null, 2),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "failure.txt"), String(e.stack || e));
  if (win)
    await win
      .screenshot({ path: path.join(run, "failure.png") })
      .catch(() => {});
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
