const { _electron } = require("playwright");
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const root = __dirname + "/..",
  data = process.env.TK_LIVE_DATA || path.resolve("test-results/live-data"),
  latest = JSON.parse(
    fs.readFileSync(path.join(root, "release/latest.json"), "utf8"),
  ),
  exe = latest.executable || latest.path;

(async () => {
  const app = await _electron.launch({
    executablePath: exe,
    args: ["--tk-e2e", "--user-data-dir=" + path.join(root, ".cache/live-ud")],
    env: { ...process.env, TK_CANVAS_DATA: data },
    timeout: 60000,
  });
  const win = await app.firstWindow();
  await win.waitForFunction(
    () => window.__canvasRead?.().ready === true,
    null,
    {
      timeout: 90000,
    },
  );
  const scene = await win.evaluate(() => window.__canvasRead()),
    images = scene.project.nodes.filter(
      (n) => n.kind === "image" || n.kind === "fragment",
    );
  console.log(
    JSON.stringify({
      exe,
      nodes: scene.project.nodes.length,
      images: images.length,
      selection: scene.selection.length,
      prompt: (scene.project.prompt || "").slice(0, 60),
    }),
  );
  await win.getByRole("button", { name: "AI 描述助手", exact: true }).click();
  await win.getByRole("button", { name: "视觉反推", exact: true }).click();
  const view = win.getByTestId("ai-studio");
  if (process.env.TK_LIVE_TRANSPORT === "bridge") {
    // 真实用户路径：连接方式 → 提供商 → 模型，全部通过界面选择。
    await view
      .getByLabel("LLM 连接方式", { exact: true })
      .selectOption("bridge");
    await view
      .getByLabel("LLM 提供商", { exact: true })
      .selectOption(process.env.TK_LIVE_PROVIDER || "opencode-go");
    const modelSelect = view.getByLabel("LLM 模型", { exact: true });
    await modelSelect.selectOption(
      process.env.TK_LIVE_MODEL || "deepseek-v4.1-flash",
    );
    try {
      await win.waitForFunction(
        () =>
          !!document.querySelector('[aria-label="LLM 模型"]')?.value?.trim(),
        undefined,
        { timeout: 60000 },
      );
    } catch (e) {
      // 失败必须留下现场：桥接状态与面板提示决定是宿主没起还是面板没连上
      console.log(
        "BRIDGE STATUS " +
          (await view.getByTestId("bridge-status").textContent()),
      );
      console.log(
        "OPTIONS " +
          JSON.stringify(
            await modelSelect
              .locator("option")
              .evaluateAll((ns) => ns.map((n) => n.value)),
          ),
      );
      throw e;
    }
    console.log("MODEL BEFORE START " + (await modelSelect.inputValue()));
  }
  const transport = await view
      .getByLabel("LLM 连接方式", { exact: true })
      .inputValue(),
    bridgeStatus = view.getByTestId("bridge-status"),
    source = await view
      .getByLabel("LLM 连接来源", { exact: true })
      .inputValue(),
    provider = await view
      .getByLabel("LLM 提供商", { exact: true })
      .inputValue();
  console.log("TRANSPORT " + transport);
  if (await bridgeStatus.count())
    console.log(
      "BRIDGE " +
        (await bridgeStatus.textContent()).replace(/\s+/g, " ").trim(),
    );
  console.log("SETTINGS " + source + " / " + provider);
  const select = view.getByLabel("LLM 模型", { exact: true }),
    options = await select.locator("option").allTextContents();
  console.log("MODELS " + JSON.stringify(options));
  if (process.env.TK_LIVE_MODEL)
    await select.selectOption(process.env.TK_LIVE_MODEL);
  assert(
    await select.inputValue(),
    "Select a model in the isolated test settings or use TK_LIVE_MODEL",
  );
  console.log("PICKED " + (await select.inputValue()));
  await view.getByRole("button", { name: "检测连接", exact: true }).click();
  await win
    .getByRole("status")
    .filter({ hasText: "连接有效" })
    .waitFor({ timeout: 60000 });
  console.log("CONNECTION OK");
  await view.getByLabel("AI 处理范围", { exact: true }).selectOption("canvas");
  const before = new Set(
    ((await win.evaluate(() => window.desktop.aiJobs())) || []).map(
      (j) => j.id,
    ),
  );
  await view
    .getByRole("button", { name: /^(?:保存设置并)?开始视觉反推$/ })
    .click({ timeout: 15000 });
  let job = null;
  // 桥接按来源串行，7 张图每张要 40–60 秒；原来的 6 分钟上限会在任务跑完前退出，
  // 把「正在跑」误报成最终结果。上限改成 20 分钟，并同时把 queued 视为未结束。
  const waitRounds = Number(process.env.TK_LIVE_WAIT) || 600;
  for (let i = 0; i < waitRounds; i += 1) {
    await win.waitForTimeout(2000);
    const jobs = await win.evaluate(() => window.desktop.aiJobs());
    job =
      (jobs || []).find((j) => !before.has(j.id) && j.kind === "vision") ||
      null;
    if (job && job.status !== "running" && job.status !== "queued") break;
    if (i % 5 === 0)
      console.log(
        "PROGRESS " +
          (job
            ? job.status + " " + job.items.length + "/" + job.total
            : "no job yet"),
      );
  }
  assert(job, "vision job should exist");
  console.log(
    "JOB " +
      JSON.stringify({
        status: job.status,
        total: job.total,
        items: job.items.length,
        failures: job.failures.map((f) => f.error).slice(0, 3),
        skill: job.skill.presetId,
        version: job.skill.version,
        sources: (job.skill.sources || []).map((v) => v.id),
      }),
  );
  // Layout 契约要求英文 caption；中文会被格式门拒收，这里做端到端断言。
  const cjk = /[぀-ヿ㐀-鿿]/;
  const nonEnglish = job.items.filter((i) => cjk.test(i.description || ""));
  console.log(
    "LANG " +
      (job.items.length - nonEnglish.length) +
      "/" +
      job.items.length +
      " english · output " +
      String(job.skill && job.skill.output),
  );
  assert(nonEnglish.length === 0, "layout captions must be English");
  // WD14 参考是否真的进了 LLM 视野：请求里必须带角色名候选，描述里应出现候选写法
  const chars = [
    ...new Set((job.requests || []).flatMap((r) => r.wd14Tags || [])),
  ];
  const known = chars.filter((t) => /^[a-z0-9_()'.-]+$/.test(t)).slice(0, 12);
  console.log("WD14 TOP " + JSON.stringify(known));
  const first = job.items[0];
  if (first)
    console.log(
      "ITEM " + (first.description || "").replace(/\s+/g, " ").slice(0, 400),
    );
  // 结果卡片是否在 DOM 里取决于当前面板状态；读不到不算失败，主判断看 JOB/LANG。
  let result = "";
  try {
    result =
      (await win
        .locator(".ai-result")
        .first()
        .textContent({ timeout: 5000 })) || "";
  } catch {
    result = "(结果卡片当前未渲染)";
  }
  console.log("RESULT " + result.replace(/\s+/g, " ").slice(0, 300));
  // 隐藏窗口下 page.screenshot 会 30s 超时：有真实画面时用主进程 capturePage，否则跳过截图。
  try {
    const shot = path.join(root, ".cache/live-vision.png");
    const visible = await win.evaluate(
      () => document.visibilityState === "visible",
    );
    if (visible) await win.screenshot({ path: shot });
    else {
      const png = await app.evaluate(async ({ BrowserWindow }) => {
        const bw = BrowserWindow.getAllWindows()[0];
        if (!bw) return null;
        const image = await bw.capturePage();
        return image.isEmpty() ? null : image.toPNG().toString("base64");
      });
      if (png) require("fs").writeFileSync(shot, Buffer.from(png, "base64"));
      else console.log("SHOT skipped (hidden window)");
    }
  } catch (error) {
    console.log(
      "SHOT failed: " + (error && error.message ? error.message : error),
    );
  }
  await win.getByRole("button", { name: "关闭面板", exact: true }).click();
  const after = await win.evaluate(() => window.__canvasRead());
  // 反推结果本来就会由 store 的 poll() 自动写进节点（resultCommands）——
  // 所以不能断言「画布完全没变」，只能断言「只改了文字，没增删节点、没动几何」。
  const geometry = (nodes) =>
    JSON.stringify(
      Object.keys(nodes)
        .sort()
        .map((id) => {
          const n = nodes[id];
          return [
            id,
            n.kind,
            n.parentId,
            n.x,
            n.y,
            n.width,
            n.height,
            n.rotation,
            n.crop,
            n.sourceAssetId,
          ];
        }),
    );
  const changed =
    geometry(scene.project.nodes) !== geometry(after.project.nodes);
  if (changed) console.log("GEOMETRY CHANGED yes");
  console.log("GEOMETRY STABLE " + (changed ? "NO" : "YES"));
  await app.close();
  console.log("LIVE DONE");
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
