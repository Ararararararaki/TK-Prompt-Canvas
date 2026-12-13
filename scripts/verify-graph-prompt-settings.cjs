const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { _electron } = require("playwright");
const sharp = require("sharp");
const { AssetRegistry } = require("../desktop/electron/assets.js");
const {
  writeProject,
  readProject,
} = require("../desktop/electron/persistence.js");
const { emptyProject } = require("../desktop/shared/model.js");
const { createGraphNode } = require("../desktop/shared/prompt-graph.js");
const capture = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const run = fs.mkdtempSync(
  path.join(root, "test-results", "graph-prompt-settings-"),
);
const data = path.join(run, "data");
const exe = process.env.TK_CANVAS_TEST_EXE;
const mode = process.env.TK_CANVAS_GRAPH_TEST_MODE || "fixture";
const checks = [];
const calls = [];
const queuedOutputs = [];
const errors = [];
const reports = [];
const rule =
  "Describe the selected person and retain the established location and camera.";
const pass = (text) => {
  checks.push(text);
  console.log("PASS " + text);
};
let server, app;

async function fixture(env) {
  server = http.createServer((req, res) => {
    if (req.url === "/v1/models") {
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          data: ["graph-model-a", "graph-model-b"].map((id) => ({
            id,
            modalities: { input: ["text", "image/png"] },
          })),
        }),
      );
      return;
    }
    if (req.url !== "/v1/chat/completions") return res.writeHead(404).end();
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const parts = body.messages.find(({ role }) => role === "user").content;
      const args = JSON.parse(parts[0].text);
      const canvas = args.layoutCanvas;
      calls.push({
        model: body.model,
        args,
        system: body.messages[0].content,
        image: parts.some((part) =>
          part.image_url?.url?.startsWith("data:image/jpeg;base64,"),
        ),
      });
      const override = queuedOutputs.shift();
      if (override === 503) {
        res.writeHead(503, { "Content-Type": "application/json" });
        return res.end(
          JSON.stringify({ error: { message: "fixture unavailable" } }),
        );
      }
      const reply =
        override ??
        (canvas
          ? JSON.stringify({
              width: canvas.width - (calls.length === 1 ? 16 : 0),
              height: canvas.height,
              bbox_coord_space: "abs",
              bbox_format: "xyxy",
              summary: {
                caption:
                  "A pink-haired woman sits to the left of a blue chair.",
              },
              items: [
                {
                  label: "character",
                  caption:
                    "An adult woman with pink hair and a red jacket, seated on the left.",
                  bbox: [64, 96, 400, 640],
                },
                {
                  label: "object",
                  caption: "A blue chair on the right.",
                  bbox: [704, 176, 1008, 688],
                },
              ],
            })
          : "pink_hair, red_jacket, sitting, chair");
      res.setHeader("Content-Type", "application/json");
      res.end(
        JSON.stringify({
          model: body.model,
          choices: [{ message: { content: reply }, finish_reason: "stop" }],
        }),
      );
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  env.DSH_HOME = path.join(run, "dsh");
  env.TK_GRAPH_MODEL_TEST_KEY = "test-key";
  const profile = path.join(
    env.DSH_HOME,
    "profiles",
    "web",
    "cordis.patch.yml",
  );
  fs.mkdirSync(path.dirname(profile), { recursive: true });
  fs.writeFileSync(
    profile,
    JSON.stringify([
      {
        id: "llm-pi-ai",
        config: {
          providers: {
            fixture: {
              api: "openai-completions",
              baseURL: "http://127.0.0.1:" + server.address().port + "/v1",
              apiKeyEnv: "TK_GRAPH_MODEL_TEST_KEY",
              models: [{ id: "graph-model-a", name: "First model" }],
            },
          },
        },
      },
    ]),
  );
}

async function launch(env) {
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  const win = await app.firstWindow();
  const native = await app.browserWindow(win);
  assert(
    await native.evaluate(
      (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
    ),
  );
  await native.dispose();
  win.on("pageerror", (error) => errors.push(String(error)));
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await win.getByRole("button",{name:"节点连线",exact:true}).click();
  return win;
}

const named = (parent, name) =>
  parent.getByRole("button", { name, exact: true });

async function verifyPresets(
  win,
  env,
  {
    recovery,
    settings,
    source,
    transform,
    combine,
    extraText,
    extraPerson,
    extraTransform,
  },
) {
  const details = () => win.getByRole("complementary", { name: "卡片详情" });
  const card = (id) => win.locator(`[data-card-id="${id}"]`);
  const field = (name) => details().getByRole("textbox", { name, exact: true });
  const editor = (parent) =>
    parent
      .locator(".graph-instruction")
      .filter({
        has: win.getByRole("combobox", {
          name: "额外修改预设",
          exact: true,
        }),
      })
      .last();
  const pick = (parent) =>
    parent.getByRole("combobox", { name: "额外修改预设", exact: true });
  const state = () => win.evaluate(() => window.__canvasRead().project);
  const node = async (id) =>
    (await state()).promptGraph.nodes.find((item) => item.id === id);
  const readConfig = () => JSON.parse(fs.readFileSync(settings, "utf8"));
  const runFromFocus = async (input, button) => {
    await input.focus();
    assert(await input.evaluate((el) => el === document.activeElement));
    await button.evaluate((el) => el.click());
    assert(await input.evaluate((el) => el === document.activeElement));
  };
  const saveInstruction = async (parent, input, name, text, mode) => {
    await input.fill(text);
    const controls = editor(parent);
    await runFromFocus(input, named(controls, "另存为"));
    const body = controls.getByLabel("预设正文", { exact: true });
    assert.equal(await body.inputValue(), text);
    if (mode) await controls.getByLabel("预设应用方式").selectOption(mode);
    await controls.getByLabel("预设名称", { exact: true }).fill(name);
    await named(controls, "保存预设").click();
    await controls
      .getByLabel("预设名称", { exact: true })
      .waitFor({ state: "detached" });
    assert.equal(await input.inputValue(), text);
    return pick(parent).inputValue();
  };
  const quickImage = () =>
    win.getByRole("dialog", { name: "图片快速反推", exact: true });
  const openQuick = async () => {
    await card(source.id).click({
      button: "right",
      position: { x: 28, y: 28 },
    });
    await win.getByRole("menuitem", { name: "快速反推", exact: true }).click();
    await quickImage().getByText("补充要求", { exact: true }).click();
  };
  const instruction = field("额外修改");
  assert.equal(await pick(details()).inputValue(), "");
  const oneOff =
    "Only for this run: keep the left window and the original camera.";
  await instruction.fill(oneOff);
  const originalCalls = calls.length;
  const previousSignature = (await node(transform.id)).result.signature;
  await runFromFocus(instruction, named(details(), "生成换人提示词"));
  await win.waitForFunction(
    ({ id, previous }) => {
      const result = window
        .__canvasRead()
        .project.promptGraph.nodes.find((item) => item.id === id).result;
      return result?.signature && result.signature !== previous;
    },
    { id: transform.id, previous: previousSignature },
  );
  assert.equal(calls.length, originalCalls + 1);
  assert.equal(calls.at(-1).args.instruction, oneOff);
  assert.deepEqual(
    await win.evaluate(
      async () => (await window.desktop.aiConfig()).graphInstructionPresets,
    ),
    [],
  );
  await named(details(), "关闭卡片详情").click();
  await named(card(extraTransform.id), "编辑").click();
  const ordinaryText = "Only the blue chair and its angle.";
  await field("本步要求").fill(ordinaryText);
  await runFromFocus(
    field("本步要求"),
    named(card(extraTransform.id), "生成本步词"),
  );
  await win.waitForFunction(
    (id) =>
      !!window
        .__canvasRead()
        .project.promptGraph.nodes.find((item) => item.id === id).result,
    extraTransform.id,
  );
  assert.equal(calls.at(-1).args.instruction, ordinaryText);
  await named(details(), "关闭卡片详情").click();
  await named(card(transform.id), "编辑").click();
  pass(
    "Replacement and ordinary transform run the focused free-form textarea without creating a preset",
  );

  const firstText = "Keep the same angle.";
  const firstId = await saveInstruction(
    details(),
    instruction,
    "角度",
    firstText,
    "replace",
  );
  const secondText = "Use warm rim light.";
  const secondId = await saveInstruction(
    details(),
    instruction,
    "轮廓光",
    secondText,
    "append",
  );
  assert.notEqual(firstId, secondId);
  const controls = editor(details());
  await pick(details()).selectOption(firstId);
  assert.equal(await instruction.inputValue(), firstText);
  await pick(details()).selectOption(secondId);
  assert.equal(await instruction.inputValue(), firstText + "\n" + secondText);
  await named(controls, "编辑").click();
  await controls.getByLabel("预设名称").fill("轮廓光修订");
  await controls.getByLabel("预设正文").fill("Use soft moonlight.");
  await controls.getByLabel("预设应用方式").selectOption("replace");
  await named(controls, "保存预设").click();
  await controls.getByLabel("预设名称").waitFor({ state: "detached" });
  assert.equal(await instruction.inputValue(), firstText + "\n" + secondText);
  const updated = "Updated focused draft.\nKeep the silhouette.";
  await instruction.fill(updated);
  await runFromFocus(instruction, named(controls, "更新预设"));
  await controls
    .locator('option[value="' + secondId + '"]')
    .waitFor({ state: "attached" });
  await named(controls, "更新预设").evaluate(
    (el) =>
      new Promise((resolve) => {
        const watch = new MutationObserver(() => {
          if (!el.disabled) {
            watch.disconnect();
            resolve();
          }
        });
        if (el.disabled) watch.observe(el, { attributes: true });
        else resolve();
      }),
  );
  assert.equal(
    readConfig().graphInstructionPresets.find(({ id }) => id === secondId).text,
    updated,
  );
  await named(controls, "追加").click();
  assert.equal(await instruction.inputValue(), updated + "\n" + updated);
  await named(controls, "删除").click();
  assert.equal(readConfig().graphInstructionPresets.length, 2);
  await named(controls, "确认删除").click();
  await pick(details())
    .locator(`option[value="${secondId}"]`)
    .waitFor({ state: "detached" });
  assert.equal(await instruction.inputValue(), updated + "\n" + updated);
  await named(controls, "清空").click();
  assert.equal((await node(transform.id)).instruction, "");
  await pick(details()).selectOption(firstId);
  await capture(app, win, { path: path.join(run, "instruction-presets.png") });
  pass(
    "Instruction presets create, replace, append, edit, update focused draft, clear and confirm deletion without clearing the textarea",
  );

  await named(controls, "另存为").click();
  await named(controls, "保存预设").click();
  await controls
    .getByRole("alert")
    .filter({ hasText: "请填写预设名称" })
    .waitFor();
  await controls.getByLabel("预设名称").fill("角度");
  await named(controls, "保存预设").click();
  await controls.getByRole("alert").filter({ hasText: /同名/ }).waitFor();
  await controls.getByLabel("预设名称").fill("失败重试");
  const backup = settings + ".test-save-failure";
  fs.renameSync(settings, backup);
  try {
    fs.mkdirSync(settings);
    await named(controls, "保存预设").click();
    await controls
      .getByRole("alert")
      .filter({ hasText: /EISDIR|EPERM|operation|directory/i })
      .waitFor();
    assert.equal(
      await controls.getByLabel("预设名称").inputValue(),
      "失败重试",
    );
    assert.equal(await controls.getByLabel("预设正文").inputValue(), firstText);
    assert.equal(await instruction.inputValue(), firstText);
  } finally {
    if (fs.existsSync(settings)) fs.rmdirSync(settings);
    fs.renameSync(backup, settings);
  }
  await named(controls, "保存预设").click();
  await controls.getByLabel("预设名称").waitFor({ state: "detached" });
  pass(
    "Invalid and duplicate names plus a real config read/write blocker keep both drafts and permit retry",
  );

  const replacementSearch = details().getByRole("combobox", {
    name: "选择新人物来源",
  });
  await replacementSearch.fill("ReF_CoDe");
  const personOption = details()
    .getByRole("option")
    .filter({ hasText: extraPerson.label });
  await personOption.getByText("角色", { exact: true }).waitFor();
  await replacementSearch.press("ArrowDown");
  assert.equal(await personOption.getAttribute("aria-selected"), "true");
  await replacementSearch.press("ArrowUp");
  await replacementSearch.press("Enter");
  assert(
    (await state()).promptGraph.edges.some(
      ({ from, to, purpose }) =>
        from === extraPerson.id &&
        to === transform.id &&
        purpose === "identity",
    ),
  );
  await replacementSearch.fill("ReF_CoDe");
  await personOption.getByText("已接线").waitFor();
  await replacementSearch.fill("missing source");
  await details().getByText("没有匹配的卡片").waitFor();
  await replacementSearch.press("Escape");
  assert.equal(await replacementSearch.getAttribute("aria-expanded"), "false");
  await named(details(), "关闭卡片详情").click();
  await named(card(combine.id), "编辑").click();
  const generalSearch = details().getByRole("combobox", {
    name: "选择来源卡片",
  });
  await generalSearch.fill("mIDnigHT 文字");
  const textOption = details()
    .getByRole("option")
    .filter({ hasText: extraText.label });
  await textOption.getByText("文字", { exact: true }).waitFor();
  await capture(app, win, { path: path.join(run, "source-search.png") });
  await textOption.click();
  assert(
    (await state()).promptGraph.edges.some(
      ({ from, to }) => from === extraText.id && to === combine.id,
    ),
  );
  await generalSearch.fill("mIDnigHT");
  await textOption.getByText("已接线").waitFor();
  await generalSearch.press("Escape");
  assert.equal(await field("本步要求").inputValue(), "");
  pass(
    "Both source pickers match text, type and character triggers, and connect by mouse and keyboard without duplicate edges",
  );

  await named(details(), "关闭卡片详情").click();
  await openQuick();
  const quick = quickImage();
  const extra = quick.getByRole("textbox", { name: "补充要求", exact: true });
  assert.equal(await pick(quick).inputValue(), "");
  await pick(quick).selectOption(firstId);
  assert.equal(await extra.inputValue(), firstText);
  await pick(quick).selectOption("");
  const quickText = "Quick one-off: show both hands.";
  await extra.fill(quickText);
  await named(quick, "生成提示词").click();
  await quick
    .getByRole("textbox", { name: "生成结果", exact: true })
    .waitFor({ timeout: 30000 });
  assert.equal(calls.at(-1).args.instruction, quickText);
  const quickId = await saveInstruction(
    quick,
    extra,
    "快捷来源",
    quickText,
    "append",
  );
  await named(editor(quick), "删除").click();
  await named(editor(quick), "确认删除").click();
  await pick(quick)
    .locator(`option[value="${quickId}"]`)
    .waitFor({ state: "detached" });
  assert.equal(await extra.inputValue(), quickText);
  assert(
    !readConfig().graphInstructionPresets.some(({ id }) => id === quickId),
  );
  await named(quick, "关闭面板").click();
  pass(
    "Quick reverse shares presets, runs handwritten requirements, and retains the current text through deletion",
  );

  await named(card(transform.id), "编辑").click();
  assert.equal(await instruction.inputValue(), firstText);
  await named(details(), "存为节点预设").click();
  const nameInput = details().getByRole("textbox", { name: "节点预设名称" });
  await nameInput.fill("换人组合设置");
  const checkbox = details().getByRole("checkbox", {
    name: "一并保存额外修改",
  });
  assert(await checkbox.isChecked());
  await checkbox.uncheck();
  await named(details(), "保存节点预设").click();
  await details().getByText("已存入「项目资源 → 预设」").waitFor();
  const nodePreset = readConfig().graphNodePresets[0];
  assert.equal(nodePreset.instruction, undefined);
  assert.equal(nodePreset.role, "replacement");
  assert.equal(nodePreset.promptOptions.model, "graph-model-b");
  assert.equal(nodePreset.promptOptions.wd14, false);
  assert.equal(nodePreset.promptOptions.layoutSize.width, 1152);
  await named(details(), "关闭卡片详情").click();
  await named(card(combine.id), "编辑").click();
  const comboText = "Midnight. Keep distinct lighting.";
  await field("本步要求").fill(comboText);
  await named(win, "预设").click();
  const library = win.locator(".graph-preset-library");
  const query = win.getByRole("textbox", { name: "搜索资源" });
  await query.fill("换人物 graph-model");
  const presetCard = library.getByRole("article", { name: nodePreset.name });
  await presetCard.getByText(/未保存正文/).waitFor();
  await named(presetCard, "应用到当前节点").click();
  assert.equal((await node(combine.id)).kind, "transform");
  assert.equal((await node(combine.id)).instruction, comboText);
  await win.keyboard.press("Control+z");
  assert.equal((await node(combine.id)).kind, "combine");
  assert.equal(await field("本步要求").inputValue(), comboText);
  await named(presetCard, "编辑").click();
  await presetCard.getByLabel("编辑节点预设名称").fill("复用本步设置");
  await named(presetCard, "保存名称").click();
  const renamed = library.getByRole("article", { name: "复用本步设置" });
  await named(renamed, "编辑").click();
  await renamed.getByRole("checkbox", { name: "更新时一并保存正文" }).check();
  await named(renamed, "用当前节点更新").click();
  await query.fill("midnight existing layout");
  await renamed.getByText(/已保存正文/).waitFor();
  await named(renamed, "加入画布").click();
  await win.waitForFunction(
    (name) =>
      window
        .__canvasRead()
        .project.promptGraph.nodes.some((n) => n.label === name),
    "复用本步设置",
  );
  await renamed.dragTo(win.locator(".graph-canvas"), {
    targetPosition: { x: 110, y: 210 },
  });
  const additions = (await state()).promptGraph.nodes.filter(
    (item) => item.label === "复用本步设置",
  );
  assert.equal(additions.length, 2);
  assert(
    additions.every(
      (item) => item.kind === "combine" && item.instruction === comboText,
    ),
  );
  await capture(app, win, { path: path.join(run, "node-presets.png") });
  pass(
    "Library searches node preset details, applies settings with Ctrl+Z, renames and updates, and adds by click and drag",
  );

  await named(details(), "关闭卡片详情").click();
  await named(card(transform.id), "编辑").click();
  const focusedOnClose = "Unblurred input survives app shutdown.";
  await instruction.fill(focusedOnClose);
  await instruction.focus();
  await app.close();
  app = null;
  assert.equal(
    readProject(recovery).promptGraph.nodes.find(
      ({ id }) => id === transform.id,
    ).instruction,
    focusedOnClose,
  );
  win = await launch(env);
  await named(win, "查看全部").click();
  await named(card(transform.id), "编辑").click();
  assert.equal(await field("额外修改").inputValue(), focusedOnClose);
  assert.equal(await pick(details()).inputValue(), "");
  assert(await pick(details()).locator(`option[value="${firstId}"]`).count());
  await named(win, "预设").click();
  const restoredLibrary = win.locator(".graph-preset-library");
  const restoredPreset = restoredLibrary.getByRole("article", {
    name: "复用本步设置",
  });
  await named(restoredPreset, "删除").click();
  assert.equal(
    (await state()).promptGraph.nodes.filter(
      (item) => item.label === "复用本步设置",
    ).length,
    2,
  );
  await named(restoredPreset, "确认删除").click();
  await restoredPreset.waitFor({ state: "detached" });
  assert.equal(
    (await state()).promptGraph.nodes.filter(
      (item) => item.label === "复用本步设置",
    ).length,
    2,
  );
  await named(details(), "存为节点预设").click();
  await details().getByLabel("节点预设名称").fill("跨项目设置");
  await named(details(), "保存节点预设").click();
  await details().getByText("已存入「项目资源 → 预设」").waitFor();
  const oldProjectId = (await state()).id;
  await win.getByRole("button", { name: "新建项目", exact: true }).click();
  await win.waitForFunction(
    (id) => window.__canvasRead().project.id !== id,
    oldProjectId,
  );
  const sharedPreset = restoredLibrary.getByRole("article", {
    name: "跨项目设置",
  });
  await named(sharedPreset, "加入画布").click();
  const newNode = (await state()).promptGraph.nodes[0];
  assert.equal(newNode.label, "跨项目设置");
  assert.equal(newNode.instruction, focusedOnClose);
  await named(card(newNode.id), "编辑").click();
  await pick(details()).selectOption(firstId);
  assert.equal(await field("额外修改").inputValue(), firstText);
  assert.equal((await state()).schemaVersion, 8);
  pass(
    "Draft and both preset types recover from restart, deleting settings spares cards, and presets apply in a new project",
  );
}

async function main() {
  assert(["fixture", "direct", "agent"].includes(mode));
  const env = {
    ...process.env,
    TK_CANVAS_DATA: data,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  if (mode === "fixture") await fixture(env);
  const skillHome =
    mode === "fixture"
      ? env.DSH_HOME
      : (env.CODEX_HOME = path.join(run, "codex"));
  const skillFolder = path.join(skillHome, "skills", "fixture-layout");
  const skillFile = path.join(skillFolder, "SKILL.md");
  const writeSkill = (body) =>
    fs.writeFileSync(
      skillFile,
      `---\nname: Test existing Layout Skill\nstyle: layout\ndescription: Existing fixture skill without a copied rule.\n---\n\n${body}\n`,
    );
  fs.mkdirSync(path.join(skillFolder, "references"), { recursive: true });
  fs.writeFileSync(
    path.join(skillFolder, "references", "layout.md"),
    "Existing test Layout reference.",
  );
  writeSkill(rule);
  const models =
    mode === "fixture"
      ? ["graph-model-a", "graph-model-b"]
      : ["grok-4.7", "gemini-4-argon"];
  const bridgeUrl = "http://127.0.0.1:3080";
  const dshHome =
    process.env.TK_CANVAS_DSH_HOME || path.join(require("node:os").homedir(), ".dsh");
  const artifacts = () =>
    ["sessions", "storages/session_projcache/sessions"]
      .flatMap((dir) =>
        fs
          .readdirSync(path.join(dshHome, dir), {
            recursive: true,
            withFileTypes: true,
          })
          .filter(({ name }) => name.startsWith("tk-canvas-agent-"))
          .map(({ parentPath, name }) => path.join(parentPath, name)),
      )
      .sort();
  if (mode === "agent") {
    const status = await fetch(bridgeUrl + "/tk-annotate/agent");
    assert.equal((await status.json()).conversationStorage, "memory");
  }
  const previousArtifacts = mode === "agent" ? artifacts() : [];
  const original = path.join(run, "sample.png");
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="768" height="512"><rect width="768" height="512" fill="#e1d7c7"/><rect y="392" width="768" height="120" fill="#9f8a72"/><rect x="516" y="256" width="132" height="94" rx="12" fill="#316793"/><path d="M522 350v100m116-100v100" stroke="#274557" stroke-width="12"/><path d="M98 395v-48q0-52 30-61h134q35 13 38 65v44z" fill="#a93638"/><circle cx="194" cy="233" r="56" fill="#cc8c61"/><path d="M137 229q-10-78 58-78t56 66q-43-45-114 12" fill="#623c25"/><circle cx="176" cy="234" r="4"/><circle cx="212" cy="234" r="4"/><path d="M179 257q15 9 29 0" fill="none" stroke="#824e31" stroke-width="4"/><path d="M149 391l-8 59m96-59 9 59" stroke="#44394a" stroke-width="28"/></svg>';
  await sharp(Buffer.from(svg)).png().toFile(original);
  const asset = await new AssetRegistry(data).register(original);
  const source = {
    ...createGraphNode("reference", 48, 92),
    label: "原图 · 测试插画",
    source: { kind: "image", assetId: asset.id },
  };
  const identity = {
    ...createGraphNode("reference", 48, 390),
    label: "替换人物 · 粉发",
    source: {
      kind: "text",
      text: "An adult woman with pink bobbed hair, blue eyes and a narrow silver hair clip.",
    },
  };
  const transform = {
    ...createGraphNode("transform", 436, 150),
    label: "换人物 · 测试",
    role: "replacement",
    anchorId: source.id,
    identityId: identity.id,
  };
  const combine = {
    ...createGraphNode("combine", 785, 150),
    label: "组合 · 测试",
  };
  const extraText = {
    ...createGraphNode("reference", 48, 700),
    label: "额外文字参考",
    source: { kind: "text", text: "A quiet midnight setting." },
  };
  const extraPerson = {
    ...createGraphNode("reference", 420, 700),
    label: "备用角色",
    source: {
      kind: "character",
      character: {
        id: "test",
        name: "Fixture Name",
        trigger: "ref_code",
        source: "manual",
      },
    },
  };
  const extraTransform = {
    ...createGraphNode("transform", 780, 700),
    label: "额外提取",
  };
  const project = emptyProject();
  project.assets = [asset];
  project.workspace.editorView = "workflow";
  project.promptGraph = {
    nodes: [
      source,
      identity,
      transform,
      combine,
      ...(mode === "fixture" ? [extraText, extraPerson, extraTransform] : []),
    ],
    edges: [
      { from: source.id, to: transform.id },
      { from: identity.id, to: transform.id },
      { from: transform.id, to: combine.id },
      ...(mode === "fixture"
        ? [{ from: source.id, to: extraTransform.id }]
        : []),
    ],
  };
  const checkSwitches = process.env.TK_CANVAS_TEST_SWITCHES === "1";
  if (checkSwitches) {
    assert.equal(mode, "fixture", "Stage input checks are loopback only");
    transform.promptOptions = { wd14: false, correctBindings: false };
    project.promptGraph.nodes = [source, identity, extraPerson, extraText, transform];
    project.promptGraph.edges = [
      { from: source.id, to: transform.id },
      { from: identity.id, to: transform.id },
      { from: extraPerson.id, to: transform.id, purpose: "identity" },
      { from: extraText.id, to: transform.id, purpose: "context", slot: "light", forPerson: identity.id },
    ];
  }
  const recovery = path.join(data, "recovery.tkcanvas");
  writeProject(recovery, project);
  fs.mkdirSync(path.join(data, "ai"), { recursive: true });
  const settings = path.join(data, "ai", "settings.json");
  const start = JSON.stringify({
    source: "dsh",
    transport: mode === "agent" ? "bridge" : "api",
    bridgeUrl,
    provider: mode === "fixture" ? "fixture" : "opencode-go",
    model: models[0],
  });
  fs.writeFileSync(settings, start);

  let win = await launch(env);
  if (checkSwitches) {
    console.log(run);
    win.setDefaultTimeout(15000);
    const click = (name) => named(win, name).click();
    await click("拼图舞台");
    const generate = async (n) => {
      const reply = "A person working in a studio, view " + n + ".";
      queuedOutputs.push(reply);
      await click("生成提示词");
      await win.locator(".puzzle-output-preview").filter({ hasText: reply }).waitFor();
      assert.equal(calls.length, n);
      assert.equal(calls[n-1].image, true);
      return calls[n-1].args;
    };
    await click("隐藏 角色 Fixture Name");
    const first = await generate(1);
    assert.equal(first.evidence.length, 3);
    assert.equal(first.evidence[1].purpose, "NEW_IDENTITY");
    assert.match(first.evidence[1].text, /pink bobbed/);
    assert.equal(first.evidence[2].forIdentityIndex, 1);
    assert.doesNotMatch(JSON.stringify(first), /ref_code|Fixture Name/);
    await named(win, "恢复 角色 Fixture Name").click({modifiers:["Alt"]});
    const second = await generate(2);
    assert.equal(second.evidence.length, 2);
    assert.equal(second.evidence[1].identityIndex, 1);
    assert.equal(second.evidence[1].name, "Fixture Name");
    assert.doesNotMatch(JSON.stringify(second), /pink bobbed|midnight|粉发/);
    await named(win, "退出独显 角色 Fixture Name").click({modifiers:["Alt"]});
    await click("隐藏 角色 替换人物 · 粉发");
    const mainOnly = await generate(3);
    assert.equal(mainOnly.evidence.length, 1);
    assert.equal(mainOnly.aspect, "free");
    assert.equal(mainOnly.bindings, undefined);
    assert.equal(await win.locator(".puzzle-char-chip").count(), 2);
    await click("恢复 角色 替换人物 · 粉发");
    await click("隐藏 光影 额外文字参考");
    const last = await generate(4);
    assert.equal(last.evidence.length, 2);
    assert.doesNotMatch(JSON.stringify(last), /midnight|ref_code/);
    assert.deepEqual(errors, []);
    pass("Actual stage requests exclude paused roles and references and keep original with all roles paused");
    fs.writeFileSync(path.join(run, "results.json"), JSON.stringify({run, mode, checks, calls}, null, 2));
    return;
  }
  const card = (id) => win.locator(`[data-card-id="${id}"]`);
  const details = () => win.getByRole("complementary", { name: "卡片详情" });
  const label = (name) => details().getByLabel(name, { exact: true });
  await named(win, "查看全部").click();
  await named(card(transform.id), "编辑").click();
  assert.equal(await label("扩写 Skill").inputValue(), "caption");
  assert.equal(await label("本节点模型").inputValue(), "");
  assert.equal(await label("WD14 预反推").isChecked(), true);
  await named(details(), "检测节点模型").click();
  await details()
    .getByRole("status")
    .filter({ hasText: "已读到" })
    .waitFor({ timeout: 30000 });
  for (const model of models) {
    const option = label("本节点模型").locator(`option[value="${model}"]`);
    assert(await option.count());
    if (mode !== "agent") assert.match(await option.textContent(), /支持图片/);
  }
  await label("本节点模型").selectOption(models[1]);
  const preset =
    mode === "fixture" ? "dsh:fixture-layout" : "codex:fixture-layout";
  await label("扩写 Skill").selectOption(preset);
  assert.equal(await label("Skill 输出格式").inputValue(), "layout");
  await label("按 1536 长边选比例").selectOption("2:3");
  assert.equal(await label("Layout 宽度").inputValue(), "1024");
  await named(details(), "互换宽高").click();
  assert.equal(await label("Layout 高度").inputValue(), "1024");
  await named(details(), "缩放 ×0.5 768 × 512").click();
  assert.equal(await label("Layout 宽度").inputValue(), "768");
  await label("Layout 宽度").fill("1152");
  await label("Layout 宽度").press("Enter");
  await label("按当前长边换比例").selectOption("3:2");
  assert.equal(await label("Layout 高度").inputValue(), "768");
  await label("WD14 预反推").uncheck();
  await named(details(), "设为项目默认").click();
  assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).model, models[0]);
  pass(
    "Existing graph discovers a SKILL.md, saves its ID and uses ratio, swap and scale controls",
  );
  await details().evaluate((element) => {
    element.scrollTop = 0;
  });
  await capture(app, win, { path: path.join(run, "sidebar.png") });
  if (mode === "fixture") {
    await label("WD14 预反推").check();
    await named(details(), "生成换人提示词").click();
    await card(transform.id)
      .getByText(/请在 WD14 设置选择/)
      .waitFor();
    assert.equal(calls.length, 0);
    await label("WD14 预反推").uncheck();
    writeSkill(rule + " Live update marker.");
  }
  const runModel = async (model, previous) => {
    await label("本节点模型").selectOption(model);
    await named(details(), "生成换人提示词").click();
    const result = await win.waitForFunction(
      ({ id, previous }) => {
        const node = window
          .__canvasRead()
          .project.promptGraph.nodes.find((item) => item.id === id);
        const error = document.querySelector(
          `[data-card-id="${id}"] .graph-card-state.graph-error`,
        )?.textContent;
        if (error) return { error };
        if (node.result?.signature !== previous && node.result?.text)
          return node.result;
        return null;
      },
      { id: transform.id, previous },
      { timeout: 155000 },
    );
    const value = await result.jsonValue();
    await result.dispose();
    assert(!value.error, value.error);
    assert.equal(value.model, model);
    assert.equal(value.wd14, undefined);
    const output = JSON.parse(value.text);
    assert.equal(output.bbox_format, "yxyx");
    assert.equal(output.bbox_coord_space, "abs_centralized");
    assert(output.items.some(({ label }) => label === "character"));
    assert.match(JSON.stringify(output), /pink/i);
    reports.push({ requested: model, actual: value.model, output });
    pass("Layout compiled from " + model);
    return value.signature;
  };
  const previous = await runModel(models[1]);
  if (mode !== "fixture") {
    await runModel(models[0], previous);
  }
  await details().evaluate((element) => {
    element.scrollTop = 0;
  });
  await capture(app, win, { path: path.join(run, "result.png") });
  if (mode === "fixture") {
    assert.equal(calls.length, 2);
    for (const call of calls) {
      assert.equal(call.model, models[1]);
      assert.match(call.system, new RegExp(rule));
      assert.match(call.system, /Live update marker/);
      assert.match(call.system, /Existing test Layout reference/);
      assert.deepEqual(call.args.layoutCanvas, { width: 1152, height: 768 });
      assert.equal(call.args.aspect, "replacement");
      assert(call.image);
      assert(call.args.evidence.every((part) => !part.wd14));
    }
    assert.deepEqual(reports[0].output.items[0].bbox, [-288, -512, 256, -176]);
    pass(
      "WD14 off is respected, malformed dimensions retry once, and MOSS boxes are compiled numerically",
    );
    await named(details(), "关闭卡片详情").click();
    await named(card(combine.id), "编辑").click();
    assert.equal(await label("扩写 Skill").inputValue(), preset);
    assert.equal(await label("本节点模型").inputValue(), models[1]);
    await label("扩写 Skill").selectOption("tags");
    await named(details(), "恢复项目默认").click();
    // 0.13「设置记忆」新契约：在「跟随项目默认」的节点上改 Skill，这次选择会直接写回项目默认，
    // 所以恢复项目默认回到刚选的 tags；随后切回 preset，让后面的「重启后仍沿用 preset」断言成立。
    assert.equal(await label("扩写 Skill").inputValue(), "tags");
    await label("扩写 Skill").selectOption(preset);
    assert.equal(await label("扩写 Skill").inputValue(), preset);
    pass("Another node reuses the saved default and the detected model list");
    await named(details(), "关闭卡片详情").click();
    await card(source.id).click({
      button: "right",
      position: { x: 28, y: 28 },
    });
    await win.getByRole("menuitem", { name: "快速反推", exact: true }).click();
    const quick = win.getByRole("dialog", {
      name: "图片快速反推",
      exact: true,
    });
    assert.equal(await quick.getByLabel("本节点模型").inputValue(), models[1]);
    assert.equal(await quick.getByLabel("扩写 Skill").inputValue(), preset);
    assert.equal(await quick.getByLabel("WD14 预反推").isChecked(), false);
    await named(quick, "生成提示词").click();
    const output = quick.getByLabel("生成结果", { exact: true });
    await output.waitFor({ timeout: 30000 });
    assert.equal(JSON.parse(await output.inputValue()).bbox_format, "yxyx");
    assert.equal(calls.length, 3);
    assert.equal(calls.at(-1).model, models[1]);
    const quickRaw =
      "A full paragraph from the API, rather than a Layout draft.";
    queuedOutputs.push(quickRaw, 503);
    await named(quick, "生成提示词").click();
    const quickModelOutput = quick.getByLabel("模型原文", { exact: true });
    await quickModelOutput.waitFor({ timeout: 30000 });
    assert.equal(await quickModelOutput.inputValue(), quickRaw);
    await quick.getByText(/上游模型服务暂不可用/).waitFor();
    assert.equal(await named(quick, "加入工作流").count(), 0);
    await named(quick, "关闭面板").click();
    pass(
      "Reference context-menu reverse uses the same saved Layout Skill and model",
    );
    await named(card(transform.id), "编辑").click();
    queuedOutputs.push("  The first response is prose.\n", '{"width":1152,');
    await named(details(), "生成换人提示词").click();
    const inspect = named(card(transform.id), "查看模型原文");
    await inspect.waitFor({ timeout: 30000 });
    await inspect.click();
    const rawDialog = win.getByRole("dialog", {
      name: "模型原文",
      exact: true,
    });
    const originalText = rawDialog.getByLabel("模型原文", { exact: true });
    assert.equal(await originalText.inputValue(), '{"width":1152,');
    await rawDialog.getByLabel("选择返回").selectOption("0");
    assert.equal(
      await originalText.inputValue(),
      "  The first response is prose.\n",
    );
    await app.evaluate(({ clipboard }) => {
      clipboard.writeText = (text) => {
        globalThis.tkClipboardResult = text;
      };
    });
    await named(rawDialog, "复制原文").click();
    await rawDialog.getByText("已复制原文").waitFor();
    assert.equal(
      await app.evaluate(() => globalThis.tkClipboardResult),
      "  The first response is prose.\n",
    );
    await capture(app, win, {
      path: path.join(run, "malformed-model-output.png"),
    });
    await named(rawDialog, "关闭面板").click();
    const nodeResult = await win.evaluate(
      (id) =>
        window
          .__canvasRead()
          .project.promptGraph.nodes.find((node) => node.id === id).result.text,
      transform.id,
    );
    assert.equal(JSON.parse(nodeResult).bbox_format, "yxyx");
    assert(!nodeResult.includes("The first response"));
    pass(
      "Direct API invalid JSON exposes both original replies and copies the chosen one, keeping the last valid output; quick reverse retains its first reply after a retry HTTP error",
    );
  }
  const closed = app.waitForEvent("close");
  await named(win, "关闭").click();
  await closed;
  app = null;
  const persisted = readProject(recovery);
  assert.equal(persisted.workspace.graphPromptDefaults.skill.id, preset);
  assert.equal(persisted.workspace.graphPromptDefaults.skill.rules, undefined);
  assert.equal(persisted.workspace.graphPromptDefaults.wd14, false);
  win = await launch(env);
  await named(win, "查看全部").click();
  await named(card(transform.id), "编辑").click();
  assert.equal(await label("扩写 Skill").inputValue(), preset);
  assert.equal(
    await label("本节点模型").inputValue(),
    mode === "fixture" ? models[1] : models[0],
  );
  assert.equal(await label("WD14 预反推").isChecked(), false);
  assert.equal(await label("Layout 宽度").inputValue(), "1152");
  if (mode === "fixture") {
    assert.equal(
      persisted.promptGraph.nodes.find(({ id }) => id === transform.id)
        .lastFailure.attempts.length,
      2,
    );
    await named(details(), "查看模型原文").click();
    const raw = win.getByRole("dialog", { name: "模型原文", exact: true });
    assert.equal(
      await raw.getByLabel("模型原文", { exact: true }).inputValue(),
      '{"width":1152,',
    );
    await named(raw, "关闭面板").click();
    await named(details(), "生成换人提示词").click();
    await win.waitForFunction(
      (id) => {
        const node = window
          .__canvasRead()
          .project.promptGraph.nodes.find((item) => item.id === id);
        return !!node?.result && !node.lastFailure;
      },
      transform.id,
      { timeout: 30000 },
    );
    await named(card(transform.id), "查看模型原文").waitFor({
      state: "detached",
      timeout: 30000,
    });
    assert.equal(calls.length, 8);
    pass("Invalid responses survive restart; a valid rerun clears the failure");
    await verifyPresets(win, env, {
      recovery,
      settings,
      source,
      transform,
      combine,
      extraText,
      extraPerson,
      extraTransform,
    });
  }
  pass("Model, Skill, dimensions and WD14 setting survive app restart");
  assert.deepEqual(errors, []);
  if (mode === "agent") {
    assert.deepEqual(artifacts(), previousArtifacts);
    pass(
      "DSH temporary sessions and summaries leave no conversation artifacts",
    );
  }
  const summary = { run, mode, checks, reports };
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(summary, null, 2),
  );
  console.log(JSON.stringify({ run, mode, checks }));
}

main()
  .catch((error) => {
    console.error(run, error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await app?.close();
    server?.close();
  });
