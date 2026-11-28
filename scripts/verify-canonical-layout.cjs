// Read-only formal snapshot regression; all edits and saved projects stay in this test's directory.
const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict"),
  crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const {
  readProject,
  writeProject,
} = require("../desktop/electron/persistence");
const { AssetRegistry } = require("../desktop/electron/assets");
const { compileScene } = require("../desktop/shared/moss/adapter");
const { finalDescription } = require("../desktop/shared/prompt-content");
const { characterTags } = require("../desktop/shared/wd14-result");
const { aiConfigSchema } = require("../desktop/shared/ai");
const {
  SKILL_SOURCES,
} = require("../desktop/shared/ai-skill-sources.generated");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "canonical-layout-" + Date.now()),
  data = path.join(run, "data");
const source = path.join(
  root,
  ".snapshots/canonical-layout-1793767748495/formal-recovery.tkcanvas",
);
const hash = (f) =>
  crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex");
fs.mkdirSync(data, { recursive: true });
let app, win;
const checks = [],
  errors = [];
const check = async (name, fn) => {
  await fn();
  checks.push(name);
  console.log("PASS " + name);
};
const read = () => win.evaluate(() => window.__canvasRead().project);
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
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1680, height: 1050 }),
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
async function complete() {
  await win.getByRole("button", { name: "完整提示词", exact: true }).click();
  assert.equal(
    await win
      .getByRole("button", { name: "完整提示词", exact: true })
      .getAttribute("aria-pressed"),
    "true",
  );
  const value = await win
    .getByLabel("完整 MOSS 提示词", { exact: true })
    .inputValue();
  const compiled = compileScene(await read(), { clip: true });
  assert(compiled.prompt, JSON.stringify(compiled.issues));
  assert.equal(value, compiled.prompt);
  await win.getByRole("button", { name: "复制完整 MOSS", exact: true }).click();
  assert.equal(
    await app.evaluate(({ clipboard }) => clipboard.readText()),
    value,
  );
  return compiled;
}
(async () => {
  const beforeHash = hash(source),
    p = readProject(source),
    registry = new AssetRegistry(data);
  assert.equal(p.nodes.length, 3);
  assert.equal(p.assets.length, 119);
  const roles = new Map(
    p.nodes.map((n) => [
      n.id,
      characterTags(n.analysis?.wd14?.characters ?? [], n.tags),
    ]),
  );
  assert(
    [...roles.values()].some((tags) =>
      tags.includes("columbina_(genshin_impact)"),
    ),
  );
  for (const a of p.assets) await registry.register(a.path, a);
  p.workspace.dock = 340;
  p.workspace.left = 200;
  p.workspace.right = 290;
  p.workspace.layers = 180;
  writeProject(path.join(data, "recovery.tkcanvas"), p);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  fs.writeFileSync(
    path.join(data, "ai/settings.json"),
    JSON.stringify(
      aiConfigSchema.parse({ pipeline: "wd14-layout", preset: "moss-regions" }),
    ),
  );
  await start();
  await check(
    "Desktop toolbar is explicitly not a native drag region; full tab switches and clipboard equals actual Layout",
    async () => {
      const region = await win.locator(".results-toolbar").evaluate((el) => ({
        toolbar: getComputedStyle(el).getPropertyValue("-webkit-app-region"),
        buttons: [...el.querySelectorAll("button")].map((b) =>
          getComputedStyle(b).getPropertyValue("-webkit-app-region"),
        ),
        titlebar: getComputedStyle(
          document.querySelector(".app > header"),
        ).getPropertyValue("-webkit-app-region"),
      }));
      assert.equal(region.toolbar, "no-drag");
      assert(region.buttons.every((v) => v === "no-drag"));
      assert.equal(region.titlebar, "drag");
      const output = await complete();
      assert.equal(output.draft.items.length, 3);
      const json = JSON.parse(output.prompt);
      for (const [i, item] of json.items.entries())
        for (const tag of roles.get(output.mapping[i].nodeIds[0])) {
          assert(item.caption.includes(tag));
          assert(item.tags.includes(tag));
        }
      fs.writeFileSync(path.join(run, "complete-moss.txt"), output.prompt);
      fs.writeFileSync(
        path.join(run, "layout-draft.json"),
        JSON.stringify(output.draft, null, 2),
      );
      const python = spawnSync(
        path.join(root, "runtime/python.exe"),
        [
          "-I",
          "-B",
          path.join(
            root,
            "skills/moss-image-prompt-enhancer/scripts/compile_prompt.py",
          ),
          path.join(run, "layout-draft.json"),
          "--output",
          path.join(run, "official-compiled.txt"),
        ],
        { encoding: "utf8" },
      );
      assert.equal(python.status, 0, python.stderr);
      assert.deepEqual(
        JSON.parse(
          fs.readFileSync(path.join(run, "official-compiled.txt"), "utf8"),
        ),
        json,
      );
      fs.writeFileSync(
        path.join(run, "drag-regions.json"),
        JSON.stringify(region, null, 2),
      );
    },
  );
  let edited;
  await check(
    "Each real image displays exact character tags in its final editor; edits affect only its own Layout region",
    async () => {
      await win.getByRole("button", { name: "图片结果", exact: true }).click();
      for (const n of p.nodes) {
        await win.locator(`[data-result-node="${n.id}"]`).press("Enter");
        const text = await win
          .getByLabel("LLM 最终反推", { exact: true })
          .inputValue();
        assert.equal(
          text,
          finalDescription(
            n,
            p.entities.find((e) => e.id === n.entityId)?.character,
          ),
        );
        for (const tag of roles.get(n.id)) assert(text.includes(tag));
      }
      const target = p.nodes[0];
      await win.locator(`[data-result-node="${target.id}"]`).press("Enter");
      const editor = win.getByLabel("LLM 最终反推", { exact: true }),
        base = await editor.inputValue();
      await editor.fill(base + " Local verification edit.");
      await editor.press("Tab");
      edited = await read();
      assert(edited.nodes[0].description.endsWith("Local verification edit."));
      assert.deepEqual(edited.nodes.slice(1), p.nodes.slice(1));
      assert.deepEqual(
        edited.nodes.map((n) => [
          n.x,
          n.y,
          n.width,
          n.height,
          n.rotation,
          n.crop,
        ]),
        p.nodes.map((n) => [n.x, n.y, n.width, n.height, n.rotation, n.crop]),
      );
      const out = await complete();
      assert.equal(
        JSON.parse(out.prompt).items.filter((i) =>
          i.caption.includes("Local verification edit."),
        ).length,
        1,
      );
      await win.keyboard.press("Control+z");
      assert(
        !(await read()).nodes[0].description.includes(
          "Local verification edit.",
        ),
      );
      await win.keyboard.press("Control+y");
      assert.equal(
        (await read()).nodes[0].description,
        edited.nodes[0].description,
      );
    },
  );
  await check(
    "Official main Skill and Layout reference are visible with upstream revision, hashes and full original files",
    async () => {
      await win
        .getByRole("button", { name: "AI 描述助手", exact: true })
        .click();
      const studio = win.getByTestId("ai-studio");
      await studio
        .getByRole("button", { name: "视觉反推", exact: true })
        .click();
      assert.equal(
        await studio.getByLabel("预制 Skill 组", { exact: true }).count(),
        0,
      );
      await studio
        .getByRole("button", {
          name: "OpenMOSS 官方 Skill · 查看原文",
          exact: true,
        })
        .click();
      const sources = win.getByTestId("skill-sources");
      assert.equal(await sources.locator("li").count(), 2);
      for (const id of [
        "moss-image-prompt-enhancer",
        "moss-layout-reference",
      ]) {
        const s = SKILL_SOURCES[id];
        assert((await sources.textContent()).includes(s.sha256));
        assert((await sources.textContent()).includes(s.revision));
        assert((await sources.textContent()).includes(s.text));
      }
      await win
        .getByRole("button", { name: "关闭面板", exact: true })
        .last()
        .click();
      await win.getByRole("button", { name: "关闭面板", exact: true }).click();
    },
  );
  await check(
    "Edited result survives save/reopen; formal snapshot is unchanged and no model is invoked",
    async () => {
      await win.keyboard.press("Control+s");
      await win.waitForTimeout(500);
      await close();
      await start();
      assert.deepEqual((await read()).nodes, edited.nodes);
      await complete();
      await close();
      assert.equal(hash(source), beforeHash);
      assert.deepEqual(errors, []);
    },
  );
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        source,
        sourceHash: beforeHash,
        formalDataWrites: false,
        modelCalls: 0,
        nativeInput:
          "Playwright Electron interaction plus computed app-region; OS pointer helper unavailable",
        run,
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (e) => {
  console.error(e);
  fs.writeFileSync(path.join(run, "failure.txt"), String(e.stack || e));
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
