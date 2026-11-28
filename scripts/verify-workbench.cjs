const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  http = require("node:http"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto"),
  sharp = require("sharp");
const { emptyProject, makeNode } = require("../desktop/shared/model");
const { aiConfigSchema } = require("../desktop/shared/ai");
const { writeProject } = require("../desktop/electron/persistence");
const { AssetRegistry } = require("../desktop/electron/assets");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "workbench-" + Date.now()),
  data = path.join(run, "data");
fs.mkdirSync(data, { recursive: true });
let app,
  win,
  server,
  malformed = false,
  live = 0,
  peak = 0,
  reviewedJob = "";
const checks = [],
  errors = [],
  calls = [];
const delay = (ms) => new Promise((r) => setTimeout(r, ms));
const hash = (p) =>
  crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");
const check = async (label, fn) => {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
};
const read = () => win.evaluate(() => window.__canvasRead().project);
const lastJob = () =>
  win.evaluate(async () => (await window.desktop.aiJobs())[0]);
async function waitJob() {
  const end = Date.now() + 90000;
  while (Date.now() < end) {
    const j = await lastJob();
    if (
      j &&
      j.id !== reviewedJob &&
      !["running", "queued"].includes(j.status)
    ) {
      reviewedJob = j.id;
      return j;
    }
    await delay(150);
  }
  throw Error("Job did not finish");
}
async function start() {
  const env = { ...process.env, TK_CANVAS_DATA: data };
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
    .getByRole("combobox", { name: "工作台 WD14 并发", exact: true })
    .waitFor();
  await win.waitForFunction(
    () => !document.querySelector('[aria-label="工作台 WD14 并发"]').disabled,
  );
}
async function close() {
  const closed = app.waitForEvent("close", { timeout: 20000 });
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
}
(async () => {
  server = http.createServer(async (req, res) => {
    if (req.url === "/v1/models") {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ data: [{ id: "fixture-vision" }] }));
      return;
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const input = JSON.parse(raw),
      visual = Array.isArray(input.messages[1].content);
    const c = visual
      ? JSON.parse(input.messages[1].content[0].text)
      : JSON.parse(input.messages[1].content);
    const record = {
      visual,
      source: c.source?.id,
      nodeIds: c.nodes?.map((n) => n.id),
      wd14: c.wd14Candidates?.tags,
      task: c.task,
      extra: c.additionalInstructions,
      skill: c.skill,
      started: Date.now(),
    };
    calls.push(record);
    live++;
    peak = Math.max(peak, live);
    let ended = false;
    const finish = () => {
      if (!ended) {
        ended = true;
        live--;
        record.finished = Date.now();
      }
    };
    res.once("close", finish);
    await delay(visual ? 3000 : 50);
    const content = visual
      ? {
          items: c.nodes.map((n) => ({
            nodeId: n.id,
            description: malformed
              ? "这不符合英文标签规范"
              : c.skill.output === "tags"
                ? "no_humans, geometric_object, geometric object"
                : "A colored geometric shape on a pale background.",
            uncertainty: "fixture protocol response, not an accuracy benchmark",
          })),
        }
      : {
          summary: "整理画布全局提示词",
          commands: [{ kind: "prompt", text: "Agent composed canvas prompt" }],
        };
    if (!res.destroyed) {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          choices: [
            {
              message: { content: JSON.stringify(content) },
              finish_reason: "stop",
            },
          ],
        }),
      );
    }
    finish();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/v1`;
  const p = emptyProject(),
    registry = new AssetRegistry(data),
    hashes = [];
  p.name = "提示词工作台验证";
  p.canvas.height = 912;
  p.workspace.dock = 0;
  p.prompt = "Geometric objects arranged together";
  for (let i = 0; i < 4; i++) {
    const file = path.join(run, `source-${i}.png`);
    await sharp(
      Buffer.from(
        `<svg width="360" height="240"><rect width="360" height="240" fill="#eee5d2"/><circle cx="${100 + i * 30}" cy="120" r="80" fill="${["#bf5249", "#518b70", "#416f9b", "#a58a40"][i]}"/></svg>`,
      ),
    )
      .png()
      .toFile(file);
    const a = await registry.register(file);
    p.assets.push(a);
    hashes.push(hash(file));
    if (i < 3)
      for (let j = 0; j < (i === 0 ? 2 : 1); j++)
        p.nodes.push(
          makeNode({
            name: `Source ${i} part ${j}`,
            sourceAssetId: a.id,
            x: 90 + i * 230 + j * 45,
            y: 100 + j * 80,
            width: 250,
            height: 170,
            crop: i === 0 ? [j * 0.5, 0, 0.5, 1] : [0, 0, 1, 1],
            rotation: i * 8,
            promptLocked: i === 2,
            description: i === 2 ? "Manually locked green object" : "",
          }),
        );
  }
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "ai/settings.json"),
    JSON.stringify(
      aiConfigSchema.parse({
        source: "manual",
        url,
        model: "fixture-vision",
        wdModel:
          "E:\\1AI\\ComfyUI-aki-v3\\ComfyUI\\custom_nodes\\ComfyUI-WD14-Tagger\\models\\wd-v1-4-moat-tagger-v2.onnx",
        wdConcurrency: 2,
        llmConcurrency: 2,
      }),
    ),
  );
  await start();
  const wb = () => win.getByTestId("prompt-workbench");
  await check(
    "Collapsed saved dock retains a visible 44px start/scope toolbar; expansion shows prompt, instruction and extra inputs",
    async () => {
      assert.equal((await wb().boundingBox()).height, 44);
      assert.equal(
        await wb()
          .getByRole("button", { name: "开始反推", exact: true })
          .isVisible(),
        true,
      );
      assert.match(
        await win.getByTestId("workbench-targets").textContent(),
        /4 对象 \/ 3 来源/,
      );
      await wb()
        .getByRole("button", { name: "展开或收起提示词工作台", exact: true })
        .click();
      for (const name of [
        "全局提示词",
        "工作台 Agent 指导词",
        "工作台附加要求",
      ])
        assert(
          await wb().getByRole("textbox", { name, exact: true }).isVisible(),
        );
      await win.screenshot({ path: path.join(run, "01-workbench-inputs.png") });
    },
  );
  await check(
    "Six real preset groups, primary format contract and bounded auxiliary rules are editable",
    async () => {
      await wb()
        .getByRole("combobox", { name: "预制 Skill 组", exact: true })
        .selectOption("moss-regions");
      await wb()
        .getByRole("button", { name: /查看规范/ })
        .click();
      const dlg = win.getByRole("dialog", {
        name: "预制 Skill 组与输出规范",
        exact: true,
      });
      await dlg
        .getByRole("checkbox", { name: "辅助 Skill 可见文字核对", exact: true })
        .check();
      assert(
        await dlg
          .getByRole("checkbox", {
            name: "辅助 Skill 光影与空间关系",
            exact: true,
          })
          .isDisabled(),
      );
      await win.screenshot({ path: path.join(run, "02-skill-rules.png") });
      await dlg.getByRole("button", { name: "关闭面板", exact: true }).click();
    },
  );
  await check(
    "Selected image runs actual CPU WD14, reviews one candidate and applies through one undo",
    async () => {
      await win
        .locator(`[data-node-id="${p.nodes[0].id}"] .layer-thumb`)
        .click();
      await wb()
        .getByRole("combobox", { name: "工作台处理范围", exact: true })
        .selectOption("selection");
      await wb()
        .getByRole("combobox", { name: "工作台操作", exact: true })
        .selectOption("wd14");
      await wb().getByRole("button", { name: "开始打标", exact: true }).click();
      const job = await waitJob();
      assert.equal(job.status, "completed", job.error);
      assert.equal(job.total, 1);
      assert.equal(job.items.length, 1);
      assert.equal(job.items[0].provider, "CPUExecutionProvider");
      assert.equal(calls.length, 0);
      const review = wb().getByTestId("ai-candidates");
      await review
        .getByRole("button", { name: "选择可应用候选", exact: true })
        .click();
      await review
        .getByRole("button", { name: "应用 1 条描述", exact: true })
        .click();
      assert((await read()).nodes[0].description.length > 0);
      await win.getByTestId("canvas").click({ position: { x: 10, y: 10 } });
      await win.keyboard.press("Control+z");
      assert.equal((await read()).nodes[0].description, "");
    },
  );
  await check(
    "Whole canvas runs WD14-first per source with actual overlapping Python HTTP requests and frozen Skill/extra instructions",
    async () => {
      await wb()
        .getByRole("combobox", { name: "工作台处理范围", exact: true })
        .selectOption("canvas");
      await wb()
        .getByRole("combobox", { name: "工作台操作", exact: true })
        .selectOption("vision");
      await wb()
        .getByRole("combobox", { name: "预制 Skill 组", exact: true })
        .selectOption("wd14-review");
      await wb()
        .getByRole("textbox", { name: "工作台 Agent 指导词", exact: true })
        .fill("只描述可见几何物体");
      await wb()
        .getByRole("textbox", { name: "工作台附加要求", exact: true })
        .fill("保留冷色调");
      await wb().getByRole("button", { name: "开始反推", exact: true }).click();
      const job = await waitJob();
      assert.equal(job.status, "completed", job.error);
      assert.equal(job.total, 3);
      assert.equal(job.items.length, 4);
      assert.equal(peak, 2);
      assert.equal(calls.length, 3);
      assert.deepEqual(calls.map((c) => c.nodeIds.length).sort(), [1, 1, 2]);
      assert(
        calls.every(
          (c) =>
            c.wd14.length &&
            c.task === "只描述可见几何物体" &&
            c.extra === "保留冷色调" &&
            c.skill.id === "wd14-review",
        ),
      );
      assert(job.requests.every((r) => r.visionCalls === 1));
      assert.equal(job.skill.version, "canvas-skills/3");
      assert(job.skill.sources.length > 0);
      assert(
        job.items.every((i) => i.description === "no humans, geometric object"),
      );
      const review = wb().getByTestId("ai-candidates");
      await review
        .getByRole("button", { name: "选择可应用候选", exact: true })
        .click();
      await review
        .getByRole("button", { name: "应用 3 条描述", exact: true })
        .click();
      assert.equal((await read()).nodes[3].description, p.nodes[3].description);
      await win.screenshot({
        path: path.join(run, "03-reviewed-candidates.png"),
      });
    },
  );
  await check(
    "Cancel terminates active owned visual processes without starting remaining sources",
    async () => {
      const before = calls.length;
      await wb().getByRole("button", { name: "开始反推", exact: true }).click();
      for (let i = 0; i < 100 && calls.length === before; i++) await delay(100);
      assert(calls.length > before);
      await wb()
        .getByRole("button", { name: "终止工作台打标任务", exact: true })
        .click();
      const job = await waitJob();
      assert.equal(job.status, "cancelled");
      const sent = calls.length;
      await delay(3300);
      assert.equal(calls.length, sent);
      assert(sent - before <= 2);
    },
  );
  await check(
    "Nonconforming secondary tags are rejected per source and never overwrite applied descriptions",
    async () => {
      malformed = true;
      await win
        .locator(`[data-node-id="${p.nodes[0].id}"] .layer-thumb`)
        .click();
      await wb()
        .getByRole("combobox", { name: "工作台处理范围", exact: true })
        .selectOption("selection");
      const before = (await read()).nodes.map((n) => n.description);
      await wb().getByRole("button", { name: "开始反推", exact: true }).click();
      const job = await waitJob();
      assert.equal(job.status, "failed");
      assert.equal(job.items.length, 0);
      assert.match(job.failures[0].error, /Skill/);
      assert.deepEqual(
        (await read()).nodes.map((n) => n.description),
        before,
      );
      malformed = false;
    },
  );
  await check(
    "Bottom Agent input produces a pending global prompt plan, explicit apply and one undo",
    async () => {
      await wb()
        .getByRole("combobox", { name: "工作台操作", exact: true })
        .selectOption("agent");
      await wb()
        .getByRole("textbox", { name: "工作台 Agent 指导词", exact: true })
        .fill("根据已应用的图片描述整理全局提示词，不改对象位置。");
      const before = (await read()).prompt;
      await wb()
        .getByRole("textbox", { name: "工作台 Agent 指导词", exact: true })
        .press("Control+Enter");
      const dlg = win.getByRole("dialog", {
        name: "Agent 计划与审核",
        exact: true,
      });
      await dlg
        .getByText("整理画布全局提示词", { exact: true })
        .first()
        .waitFor();
      assert.equal((await read()).prompt, before);
      await dlg.getByRole("button", { name: "应用计划", exact: true }).click();
      assert.equal((await read()).prompt, "Agent composed canvas prompt");
      await dlg.getByRole("button", { name: "关闭面板", exact: true }).click();
      await win.getByTestId("canvas").click({ position: { x: 10, y: 10 } });
      await win.keyboard.press("Control+z");
      assert.equal((await read()).prompt, before);
    },
  );
  await check(
    "Bottom generation entry opens workflow preview directly and sends no generation request",
    async () => {
      await wb()
        .getByRole("button", { name: "预览生图工作流", exact: true })
        .click();
      await win
        .getByRole("button", { name: "导入 API JSON", exact: true })
        .waitFor();
      await win
        .getByRole("dialog")
        .getByRole("button", { name: "关闭面板", exact: true })
        .click();
    },
  );
  await check(
    "Normal close/restart preserves prompt, guidance, extras, presets, concurrency, source hashes and source geometry",
    async () => {
      const before = await read();
      await wb()
        .getByRole("button", { name: "画布提示词与指导", exact: true })
        .click();
      await wb()
        .getByRole("textbox", { name: "工作台附加要求", exact: true })
        .fill("保留冷色调 · focused close flush");
      const closed = app.waitForEvent("close", { timeout: 20000 });
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].close(),
      );
      await closed;
      app = null;
      await start();
      assert.deepEqual((await read()).nodes, before.nodes);
      assert.equal((await read()).prompt, before.prompt);
      const c = await win.evaluate(() => window.desktop.aiConfig());
      assert.equal(c.extra, "保留冷色调 · focused close flush");
      assert.equal(
        c.agentInstruction,
        "根据已应用的图片描述整理全局提示词，不改对象位置。",
      );
      assert.equal(c.instruction, "只描述可见几何物体");
      assert.equal(c.preset, "wd14-review");
      assert.equal(c.wdConcurrency, 2);
      assert.equal(c.llmConcurrency, 2);
      p.assets.forEach((a, i) => assert.equal(hash(a.path), hashes[i]));
      await win.screenshot({ path: path.join(run, "04-restart.png") });
    },
  );
  assert.deepEqual(errors, []);
  await close();
  await new Promise((r) => server.close(r));
  server = null;
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify({ checks, errors, peak, calls, run }, null, 2),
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
  if (server) {
    server.closeAllConnections();
    server.close();
  }
  process.exitCode = 1;
});
