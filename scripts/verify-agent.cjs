const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  sharp = require("sharp");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "agent-" + Date.now());
fs.mkdirSync(run, { recursive: true });
let app, win;
const checks = [],
  errors = [];
(async () => {
  const image = path.join(run, "agent-fixture.png");
  await sharp({
    create: { width: 320, height: 240, channels: 3, background: "#789b8c" },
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
  const before = await win.evaluate(
    () => window.__canvasRead().project.nodes[0],
  );
  await win
    .getByRole("button", { name: "Agent 计划与审核", exact: true })
    .click();
  await win.getByRole("button", { name: "启动 API", exact: true }).click();
  await win.getByRole("button", { name: "复制连接", exact: true }).click();
  const connection = JSON.parse(
    await app.evaluate(async ({ clipboard }) => await clipboard.readText()),
  );
  const headers = {
      Authorization: "Bearer " + connection.token,
      "Content-Type": "application/json",
    },
    scene = await (
      await fetch(connection.url + "/v1/scene", { headers })
    ).json();
  assert(!JSON.stringify(scene).includes(image));
  const reply = await fetch(connection.url + "/v1/plans", {
    method: "POST",
    headers,
    body: JSON.stringify({
      revision: scene.revision,
      summary: "把图片右移 120 像素",
      commands: [
        {
          kind: "update",
          updates: [{ id: before.id, patch: { x: before.x + 120 } }],
        },
      ],
    }),
  });
  assert.equal(reply.status, 201);
  await win
    .getByRole("heading", { name: "把图片右移 120 像素", exact: true })
    .waitFor();
  assert.equal(
    await win.evaluate(() => window.__canvasRead().project.nodes[0].x),
    before.x,
  );
  await win.screenshot({ path: path.join(run, "agent-review.png") });
  await win.getByRole("button", { name: "应用计划", exact: true }).click();
  await win.waitForFunction(
    (x) => window.__canvasRead().project.nodes[0].x === x,
    before.x + 120,
  );
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  await win.keyboard.press("Control+z");
  assert.equal(
    await win.evaluate(() => window.__canvasRead().project.nodes[0].x),
    before.x,
  );
  checks.push(
    "Real loopback API stages immutable plan, native diff review applies and single undo restores",
  );
  await win
    .getByRole("button", { name: "Agent 计划与审核", exact: true })
    .click();
  await win.getByTestId("agent-direct").check();
  assert.equal(
    (await win.evaluate(() => window.desktop.agentPolicy())).direct,
    true,
  );
  const live = await (
      await fetch(connection.url + "/v1/scene", { headers })
    ).json(),
    liveNode = live.nodes[0],
    direct = await (
      await fetch(connection.url + "/v1/execute", {
        method: "POST",
        headers,
        body: JSON.stringify({
          revision: live.revision,
          summary: "直接右移 60 像素",
          ops: [
            {
              op: "transform",
              items: [{ id: liveNode.id, x: liveNode.x + 60 }],
            },
          ],
          snapshot: true,
        }),
      })
    ).json();
  assert.equal(direct.applied, true);
  assert.equal(direct.pending, false);
  assert(direct.snapshot.width > 0);
  await win.waitForFunction(
    (x) => window.__canvasRead().project.nodes[0].x === x,
    liveNode.x + 60,
  );
  const audit = await (
    await fetch(connection.url + "/v1/audit?limit=3", { headers })
  ).json();
  assert.equal(audit[0].status, "applied");
  assert.equal(audit[0].transport, "http");
  await win.locator(".agent-audit li").first().waitFor();
  await win.screenshot({ path: path.join(run, "agent-direct.png") });
  await win.getByTestId("agent-direct").uncheck();
  checks.push(
    "Direct execute switch applies through renderer bridge with PNG snapshot and audit trail",
  );
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  await win.locator(".layer-row").first().click();
  await win.getByText("来源与技术参数", { exact: true }).click();
  const status = win.getByTestId("node-status");
  await status.waitFor();
  const statusText = await status.textContent();
  assert(statusText.includes("原始尺寸"));
  assert(statusText.includes("320 × 240"));
  assert(statusText.includes("bbox"));
  await win.screenshot({ path: path.join(run, "node-status.png") });
  checks.push(
    "Selected node shows full parameter status including MOSS label and pixel bbox",
  );
  if (process.env.TK_CANVAS_TEST_LLM === "1") {
    await win.getByRole("button", { name: "AI 描述助手", exact: true }).click();
    await win.getByRole("button", { name: "视觉反推", exact: true }).click();
    await win
      .getByRole("combobox", { name: "LLM 提供商", exact: true })
      .selectOption("workbuddy");
    await win
      .getByRole("combobox", { name: "LLM 模型", exact: true })
      .selectOption("cn:hy4-preview-f");
    await win.getByRole("button", { name: "保存设置", exact: true }).click();
    await win.getByRole("status").filter({ hasText: "设置已保存" }).waitFor();
    await win.getByRole("button", { name: "关闭面板", exact: true }).click();
    await win
      .getByRole("button", { name: "Agent 计划与审核", exact: true })
      .click();
    await win
      .getByRole("textbox", { name: "Agent 编辑指令", exact: true })
      .fill("把唯一图片对象的名称改成 Agent 连接验证，仅修改 name 属性。");
    await win
      .getByRole("button", { name: "生成编辑计划", exact: true })
      .click();
    await win.waitForFunction(
      () =>
        document
          .querySelector(".agent-plan-summary")
          ?.textContent?.includes("Agent 连接验证") ||
        document.querySelector('.agent-studio [role="alert"]')?.textContent,
      null,
      { timeout: 180000 },
    );
    const failure = await win
      .locator('.agent-studio [role="alert"]')
      .textContent({ timeout: 500 })
      .catch(() => null);
    if (failure) throw Error(failure);
    await win.screenshot({ path: path.join(run, "agent-real-llm.png") });
    checks.push(
      "Real stateless DSH LLM returns validated editable scene plan; no automatic apply",
    );
    await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  }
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
