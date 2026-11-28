// Continue the real-image acceptance project through actual Windows controls.
const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { readProject } = require("../desktop/electron/persistence");
const root = path.resolve(__dirname, ".."),
  run = path.resolve(
    process.env.TK_REAL_ACCEPTANCE || "test-results/real-regions-1793727850999",
  ),
  data = path.join(run, "data");
assert(run.startsWith(path.join(root, "test-results") + path.sep));
let app, win;
const checks = [],
  errors = [];
const read = () => win.evaluate(() => window.__canvasRead().project);
async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}
(async () => {
  const source = path.join(data, "recovery.tkcanvas"),
    backup = path.join(run, "before-gui.tkcanvas");
  if (!fs.existsSync(backup)) {
    fs.copyFileSync(source, backup, fs.constants.COPYFILE_EXCL);
    assert(fs.readFileSync(source).equals(fs.readFileSync(backup)));
  }
  const before = readProject(source),
    girl = before.regions.find(
      (r) => r.ownerNodeId === "comic-main" && r.name === "girl",
    );
  assert(girl);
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
  await check(
    "Actual manga, stationery and sheep references render together with 32 independently editable local prompts",
    async () => {
      assert.equal((await read()).regions.length, 32);
      await win
        .getByRole("button", { name: "完整提示词", exact: true })
        .click();
      await win.screenshot({
        path: path.join(run, "actual-complex-workspace.png"),
      });
    },
  );
  await win.locator(`[data-region-id="${girl.id}"]`).click();
  await win.getByRole("button", { name: "指导此区域", exact: true }).click();
  const pop = win.getByRole("dialog", { name: "区域提示词与指导" });
  await pop.waitFor();
  await check(
    "Chinese character query uses the real read-only local Anima catalog and exposes ambiguous Hoshino versions",
    async () => {
      await pop.getByRole("button", { name: "换角色", exact: true }).click();
      await pop.getByLabel("联网补全").uncheck();
      await pop.getByLabel("查询角色名称或作品").fill("星野");
      await pop.getByRole("button", { name: "查询角色", exact: true }).click();
      await pop.locator(".character-results button").first().waitFor();
      assert((await pop.locator(".character-results button").count()) > 1);
      await pop
        .locator(".character-results button")
        .filter({
          has: win.getByText("Hoshino (Blue Archive)", { exact: true }),
        })
        .click();
      await win.screenshot({
        path: path.join(run, "actual-targeted-guidance.png"),
      });
    },
  );
  await check(
    "Real WD14 + VLM replacement modifies only the selected person, keeps the other man unchanged, and persists the chosen library identity",
    async () => {
      await pop
        .getByLabel("区域 Agent 指导词")
        .fill(
          "把选中的这个人物换成星野，保留当前服装、姿态、动作和场景，只替换人物身份与核心外观。描述里不要混入旁边男人的特征。",
        );
      await pop
        .getByRole("button", { name: "反推并预览", exact: true })
        .click();
      const end = Date.now() + 180000;
      let job;
      while (Date.now() < end) {
        job = await win.evaluate(
          async () => (await window.desktop.aiJobs())[0],
        );
        if (
          job &&
          job.options?.replacements?.[girl.id] &&
          !["queued", "running"].includes(job.status)
        )
          break;
        await new Promise((r) => setTimeout(r, 500));
      }
      assert.equal(job?.status, "completed", job?.error);
      assert.equal(job.items.length, 1);
      assert.equal(job.items[0].nodeId, girl.id);
      assert(job.items[0].description.includes("Hoshino"));
      assert(job.items[0].tags.includes("pink_hair"));
      assert(!job.items[0].tags.includes("grey_hair"));
      assert(!job.items[0].tags.includes("forehead_jewel"));
      assert(!job.items[0].tags.includes("horns"));
      await pop
        .getByRole("button", { name: "关闭区域指导", exact: true })
        .click();
      await win
        .getByRole("button", { name: "选择可应用候选", exact: true })
        .click();
      await win
        .getByRole("button", { name: "应用 1 项修改", exact: true })
        .click();
      const after = await read();
      assert.deepEqual(
        after.regions.filter((r) => r.id !== girl.id),
        before.regions.filter((r) => r.id !== girl.id),
      );
      const changed = after.regions.find((r) => r.id === girl.id);
      assert.equal(
        after.entities.find((e) => e.id === changed.entityId).character.id,
        "hoshino_(blue_archive)",
      );
      assert(changed.tags.includes("school_uniform"));
      fs.writeFileSync(
        path.join(run, "actual-replacement-job.json"),
        JSON.stringify(job, null, 2),
      );
      await win.screenshot({
        path: path.join(run, "actual-replacement-review.png"),
      });
    },
  );
  await check(
    "Undo and redo restore target-only identity, description and retained tags on the real complex project",
    async () => {
      await win.locator(".inspector .panel-heading").click();
      await win.keyboard.press("Control+z");
      assert.deepEqual((await read()).regions, before.regions);
      await win.keyboard.press("Control+y");
      assert(
        (await read()).regions
          .find((r) => r.id === girl.id)
          .description.includes("Hoshino"),
      );
    },
  );
  await win.getByRole("button", { name: "完整提示词", exact: true }).click();
  await win.getByRole("button", { name: "复制完整 MOSS", exact: true }).click();
  const text = await app.evaluate(async ({ clipboard }) =>
    clipboard.readText(),
  );
  assert.equal(JSON.parse(text).items.length, 32);
  fs.writeFileSync(path.join(run, "after-replacement-moss.txt"), text);
  assert.deepEqual(errors, []);
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
  fs.writeFileSync(
    path.join(run, "gui-results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        run,
        visualModel: "Real WorkBuddy cn:hy4-preview-f; actual CPU WD14",
        limitation:
          "Character replacement changes the prompt; this script does not generate a new image.",
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "gui-failure.txt"), String(e.stack || e));
  if (win)
    await win
      .screenshot({ path: path.join(run, "gui-failure.png") })
      .catch(() => {});
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
