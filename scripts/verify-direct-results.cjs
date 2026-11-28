// Real complex references + actual CPU WD14 + actual selected OpenCode bridge model.
// No formal data writes. UI binding checks are distinct from the saved model-content review.
const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const {
  readProject,
  writeProject,
} = require("../desktop/electron/persistence");
const { AssetRegistry } = require("../desktop/electron/assets");
const { aiConfigSchema } = require("../desktop/shared/ai");
const { aiTargets } = require("../desktop/shared/ai-targets");
const { compileScene } = require("../desktop/shared/moss/adapter");
const {
  SKILL_SOURCES,
} = require("../desktop/shared/ai-skill-sources.generated");
const { characterTags } = require("../desktop/shared/wd14-result");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "direct-real-" + Date.now()),
  data = path.join(run, "data");
fs.mkdirSync(data, { recursive: true });
let app, win;
const checks = [],
  errors = [];
const hash = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
const read = () => win.evaluate(() => window.__canvasRead().project);
const check = async (name, fn) => {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
};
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
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1660, height: 1080 }),
  );
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await app.evaluate(
    ({ dialog }, file) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: file });
    },
    path.join(run, "edited.tkcanvas"),
  );
}
async function close() {
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
}
async function layer(id) {
  await win
    .locator(`[data-node-id="${id}"], [data-region-id="${id}"]`)
    .first()
    .click({ position: { x: 7, y: 12 } });
}
async function jobAfter(id = "") {
  let last = "";
  const end = Date.now() + 240000;
  while (Date.now() < end) {
    const j = await win.evaluate(
      async () => (await window.desktop.aiJobs())[0],
    );
    if (j && j.id !== id) {
      if (j.stage !== last) {
        last = j.stage;
        console.log("STAGE " + last);
      }
      if (!["queued", "running"].includes(j.status)) return j;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw Error("Actual model job timed out");
}
async function edit(label, value) {
  const f = win.getByLabel(label, { exact: true });
  await f.fill(value);
  await f.press("Tab");
}
(async () => {
  const source = path.join(
    root,
    "test-results/real-workspace-packaged-1793728858084/reviewed-complex.tkcanvas",
  );
  const p = readProject(source),
    beforeHash = hash(source),
    registry = new AssetRegistry(data);
  const targetIds = aiTargets(p, ["comic-main"], "selection").nodes.map(
    (n) => n.id,
  );
  for (const n of [...p.nodes, ...p.regions])
    if (targetIds.includes(n.id)) {
      n.description = "";
      n.tags = [];
      n.entityId = null;
      delete n.analysis;
    }
  p.prompt = "";
  p.workspace.aiConsumed = [];
  p.workspace.left = 180;
  p.workspace.right = 285;
  p.workspace.layers = 190;
  p.workspace.dock = 330;
  const sourceHashes = p.assets.map((a) => ({
    path: a.path,
    hash: hash(a.path),
  }));
  for (const a of p.assets) await registry.register(a.path, a);
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "ai/settings.json"),
    JSON.stringify(
      aiConfigSchema.parse({
        source: "dsh",
        transport: "api",
        provider: "workbuddy",
        model: "cn:deepseek-v4.1-flash",
        pipeline: "wd14-layout",
        preset: "moss-regions",
        wdModel:
          "E:/1AI/ComfyUI-aki-v3/ComfyUI/custom_nodes/ComfyUI-WD14-Tagger/models/wd-v1-4-moat-tagger-v2.onnx",
        instruction:
          "Use each local WD14 result as the basis. Identify visible characters when supported by the crop. Describe only that target's visible appearance, clothing, pose and scene. Keep exact WD14 tag spelling, and explain any visually contradicted tag in rejectedTags. Keep different people separate.",
      }),
    ),
  );
  await start();
  await check(
    "Real manga, overlapping references and 32 local regions render; bottom has results only",
    async () => {
      assert.equal((await read()).regions.length, 32);
      await layer("comic-main");
      assert(
        await win.getByLabel("WD14 初始标签", { exact: true }).isVisible(),
      );
      assert(await win.getByLabel("LLM 最终反推", { exact: true }).isVisible());
      const dock = win.getByTestId("prompt-workbench");
      assert.equal(await dock.locator("select").count(), 0);
      assert.equal(
        await dock.getByText("候选审核", { exact: true }).count(),
        0,
      );
      assert.equal(
        await win.getByLabel("全局提示词", { exact: true }).count(),
        0,
      );
      assert.equal(await win.getByLabel("独立图层侧栏").count(), 1);
      await win.screenshot({ path: path.join(run, "results-before.png") });
    },
  );
  await check(
    "Selected OpenCode model ID survives provider and transport changes and settings save",
    async () => {
      await win
        .getByRole("button", { name: "AI 描述助手", exact: true })
        .click();
      const studio = win.getByTestId("ai-studio");
      await studio
        .getByRole("button", { name: "视觉反推", exact: true })
        .click();
      await studio
        .getByLabel("LLM 提供商", { exact: true })
        .selectOption("opencode-go");
      await win.waitForFunction(
        () =>
          document.querySelector('[aria-label="LLM 模型"]')?.value ===
            "deepseek-v4.1-flash" &&
          !document.querySelector('[aria-label="LLM 模型"]').disabled,
      );
      assert.equal(
        await studio.getByLabel("LLM 连接方式").inputValue(),
        "bridge",
      );
      await studio.getByLabel("LLM 连接方式").selectOption("api");
      await studio.getByLabel("LLM 连接方式").selectOption("bridge");
      await win.waitForFunction(
        () =>
          document.querySelector('[aria-label="LLM 模型"]')?.value ===
            "deepseek-v4.1-flash" &&
          !document.querySelector('[aria-label="LLM 模型"]').disabled,
      );
      await studio
        .getByRole("button", { name: "保存设置", exact: true })
        .click();
      await win.getByRole("button", { name: "关闭面板", exact: true }).click();
      const c = JSON.parse(
        fs.readFileSync(path.join(data, "ai/settings.json"), "utf8"),
      );
      assert.equal(c.model, "deepseek-v4.1-flash");
      assert.equal(c.transport, "bridge");
    },
  );
  let wdJob, finalJob;
  await check(
    "Actual WD14-only writes every selected crop's initial tags directly without an LLM call",
    async () => {
      await win.getByLabel("右栏反推预设").selectOption("wd14-tags");
      await win.getByRole("button", { name: "开始反推", exact: true }).click();
      wdJob = await jobAfter();
      assert.equal(wdJob.status, "completed", wdJob.error);
      assert.equal(wdJob.requests[0].visionCalls, 0);
      await win.waitForFunction(
        (ids) =>
          ids.every(
            (id) =>
              window
                .__canvasRead()
                .project.nodes.concat(window.__canvasRead().project.regions)
                .find((n) => n.id === id)?.analysis?.wd14?.tags.length,
          ),
        targetIds,
      );
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      assert.equal(
        await win.getByLabel("LLM 最终反推", { exact: true }).inputValue(),
        "",
      );
      assert(
        (await win.getByLabel("WD14 初始标签", { exact: true }).inputValue())
          .length > 0,
      );
      fs.writeFileSync(
        path.join(run, "wd14-job.json"),
        JSON.stringify(wdJob, null, 2),
      );
    },
  );
  let correctedRegion;
  await check(
    "A user-confirmed canonical role is scoped to one real manga region before the next LLM request",
    async () => {
      correctedRegion = p.regions.find(
        (r) => r.ownerNodeId === "comic-main" && r.name === "girl",
      ).id;
      await win
        .locator(`[data-result-node="${correctedRegion}"]`)
        .press("Enter");
      const tags = await win
        .getByLabel("WD14 初始标签", { exact: true })
        .inputValue();
      await edit("WD14 初始标签", tags + ", hoshino_(blue_archive)");
      await edit(
        "右栏反推指导词",
        "User-confirmed identity for this region ONLY: hoshino_(blue_archive). Include that exact canonical token in description. Preserve the visible outfit and pose. Do not assign this identity to any other region.",
      );
      await layer("comic-main");
      assert.equal(await win.getByLabel("右栏反推指导词").inputValue(), "");
      const state = await read();
      assert(
        state.regions.find((r) => r.id === correctedRegion).analysis.wd14
          .edited,
      );
      assert(
        state.regions
          .find((r) => r.id === correctedRegion)
          .analysis.wd14.tags.includes("hoshino_(blue_archive)"),
      );
      assert(
        state.regions
          .filter((r) => r.id !== correctedRegion)
          .every((r) => !r.tags.includes("hoshino_(blue_archive)")),
      );
    },
  );
  await check(
    "Actual OpenCode bridge uses the selected model, reads scoped WD14 and directly fills final results",
    async () => {
      await win.getByLabel("右栏反推预设").selectOption("wd14-layout");
      await win.getByRole("button", { name: "开始反推", exact: true }).click();
      finalJob = await jobAfter(wdJob.id);
      fs.writeFileSync(
        path.join(run, "actual-model-job.json"),
        JSON.stringify(finalJob, null, 2),
      );
      assert.equal(finalJob.status, "completed", finalJob.error);
      assert.equal(finalJob.model, "deepseek-v4.1-flash");
      assert.equal(finalJob.requests.length, 1);
      assert.equal(finalJob.requests[0].visionCalls, 1);
      assert.equal(finalJob.initial.length, targetIds.length);
      for (const id of [
        "moss-image-prompt-enhancer",
        "moss-layout-reference",
      ]) {
        assert(finalJob.skill.instructions.includes(SKILL_SOURCES[id].text));
        assert.equal(
          finalJob.skill.sources.find((s) => s.id === id).sha256,
          SKILL_SOURCES[id].sha256,
        );
      }
      await win.waitForFunction(
        (ids) =>
          ids.every(
            (id) =>
              window
                .__canvasRead()
                .project.nodes.concat(window.__canvasRead().project.regions)
                .find((n) => n.id === id)?.description,
          ),
        targetIds,
        { timeout: 15000 },
      );
      const after = await read();
      assert(
        finalJob.items
          .find((i) => i.nodeId === correctedRegion)
          .wd14.tags.includes("hoshino_(blue_archive)"),
      );
      assert(
        after.regions
          .find((r) => r.id === correctedRegion)
          .description.includes("hoshino_(blue_archive)"),
      );
      assert(
        after.regions
          .filter((r) => r.id !== correctedRegion)
          .every((r) => !r.tags.includes("hoshino_(blue_archive)")),
      );
      for (const item of finalJob.items) {
        const n = after.nodes
          .concat(after.regions)
          .find((n) => n.id === item.nodeId);
        assert.equal(n.description, item.description);
        for (const tag of characterTags(
          item.wd14.characters ?? [],
          item.wd14.tags,
        )) {
          assert(n.tags.includes(tag), "Character tag removed: " + tag);
          assert(
            n.description.includes(tag),
            "Canonical character tag absent from final caption: " + tag,
          );
        }
        const removed = new Set(
          (item.rejectedTags ?? []).map((r) =>
            r.tag.toLowerCase().replace(/\s+/g, "_"),
          ),
        );
        for (const t of item.wd14.tags)
          assert(
            n.tags.includes(t.toLowerCase().replace(/\s+/g, "_")) ||
              removed.has(t.toLowerCase().replace(/\s+/g, "_")),
            "WD14 tag silently discarded: " + t,
          );
      }
      await win.screenshot({
        path: path.join(run, "actual-final-results.png"),
      });
    },
  );
  await check(
    "Thumbnail navigation, both editable results, full MOSS and undo/redo stay synchronized",
    async () => {
      const girl = p.regions.find(
          (r) => r.ownerNodeId === "comic-main" && r.name === "girl",
        ),
        id = girl.id;
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      await win.locator(`[data-result-node="${id}"]`).click();
      assert.equal(
        (await win.evaluate(() => window.__canvasRead())).selection[0],
        id,
      );
      const initial = await win
        .getByLabel("WD14 初始标签", { exact: true })
        .inputValue();
      await edit("WD14 初始标签", initial + ", local_edit_marker");
      await edit(
        "LLM 最终反推",
        "Edited only this girl: pink hair, blue and yellow eyes, original clothing and pose.",
      );
      const after = await read();
      assert(
        after.regions
          .find((r) => r.id === id)
          .tags.includes("local_edit_marker"),
      );
      for (const item of finalJob.items.filter((i) => i.nodeId !== id))
        assert.equal(
          after.nodes.concat(after.regions).find((n) => n.id === item.nodeId)
            .description,
          item.description,
        );
      await win
        .getByRole("button", { name: "完整提示词", exact: true })
        .click();
      const compiled = compileScene(after, { clip: true });
      assert(compiled.prompt, JSON.stringify(compiled.issues));
      assert.equal(
        await win.getByLabel("完整 MOSS 提示词", { exact: true }).inputValue(),
        compiled.prompt,
      );
      await win
        .getByRole("button", { name: "复制完整 MOSS", exact: true })
        .click();
      assert.equal(
        await app.evaluate(async ({ clipboard }) => clipboard.readText()),
        compiled.prompt,
      );
      assert(compiled.prompt.includes("local_edit_marker"));
      await win.keyboard.press("Control+z");
      await win.waitForTimeout(1300);
      assert.notEqual(
        (await read()).regions.find((r) => r.id === id).description,
        after.regions.find((r) => r.id === id).description,
      );
      await win.keyboard.press("Control+y");
      assert.equal(
        (await read()).regions.find((r) => r.id === id).description,
        after.regions.find((r) => r.id === id).description,
      );
      await win.screenshot({ path: path.join(run, "edited-full-moss.png") });
    },
  );
  await check(
    "Right sidebars collapse independently; diagnostic text never grows bottom rows",
    async () => {
      const before = await win.getByTestId("canvas").boundingBox(),
        nodes = (await read()).nodes;
      await win
        .getByRole("button", { name: "切换图层侧栏", exact: true })
        .click();
      assert(await win.getByLabel("右栏反推指导词").isVisible());
      const wider = await win.getByTestId("canvas").boundingBox();
      assert(wider.width > before.width + 150);
      await win
        .getByRole("button", { name: "切换图层侧栏", exact: true })
        .click();
      await win
        .getByRole("button", { name: "切换属性区", exact: true })
        .click();
      assert(await win.getByLabel("独立图层侧栏").isVisible());
      await win
        .getByRole("button", { name: "切换属性区", exact: true })
        .click();
      assert.deepEqual((await read()).nodes, nodes);
      assert(
        (await win.locator(".results-toolbar").boundingBox()).height <= 44,
      );
      const issues = win.getByRole("button", {
        name: "查看结果问题详情",
        exact: true,
      });
      if (await issues.count()) {
        await issues.click();
        const b = await win
          .getByRole("dialog", { name: "结果问题详情", exact: true })
          .boundingBox();
        assert(b.height <= 262);
        await win.keyboard.press("Escape");
        assert.equal(
          await win
            .getByRole("dialog", { name: "结果问题详情", exact: true })
            .count(),
          0,
        );
      }
    },
  );
  await check(
    "Native save/reopen preserves both stages and does not reapply old results",
    async () => {
      await win.keyboard.press("Control+s");
      await win.waitForTimeout(600);
      const before = await read();
      await close();
      await start();
      await win.waitForTimeout(1500);
      const after = await read();
      assert.deepEqual(after.nodes, before.nodes);
      assert.deepEqual(after.regions, before.regions);
      assert.deepEqual(after.workspace.aiConsumed, before.workspace.aiConsumed);
      assert.equal(hash(source), beforeHash);
      for (const s of sourceHashes) assert.equal(hash(s.path), s.hash);
    },
  );
  assert.deepEqual(errors, []);
  await close();
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        run,
        model: finalJob.model,
        targetIds,
        contentReview:
          "See actual-model-job.json and actual-final-results.png. HTTP success is not visual accuracy.",
      },
      null,
      2,
    ),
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
