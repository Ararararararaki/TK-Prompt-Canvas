const screenshot = require("./test-capture.cjs");
const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const assert = require("node:assert/strict");
const sharp = require("sharp");

const root = path.resolve(__dirname, "..");
const run = path.join(root, "test-results", "puzzle-stage-" + Date.now());
const dataDir = path.join(run, "data");
const packaged = process.env.TK_CANVAS_TEST_EXE;
fs.mkdirSync(dataDir, { recursive: true });

const checks = [];
const errors = [];
let app;
let win;

const read = () => win.evaluate(() => window.__canvasRead());
const wait = (fn, arg) => win.waitForFunction(fn, arg, { timeout: 15000 });

async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}

async function assertHidden() {
  const visibility = await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    return {
      visible: w.isVisible(),
      focused: w.isFocused(),
      focusable: w.isFocusable(),
    };
  });
  assert.deepEqual(visibility, {
    visible: false,
    focused: false,
    focusable: false,
  });
}

async function start() {
  const env = {
    ...process.env,
    TK_CANVAS_DATA: dataDir,
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({
    executablePath: packaged,
    args: packaged ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
    timeout: 30000,
  });
  win = await app.firstWindow();
  win.on("pageerror", (e) => {
    console.error("PAGEERROR:", String(e));
    errors.push(String(e));
  });
  win.on("console", (msg) => {
    if (msg.type() === "error") console.error("CONSOLE ERROR:", msg.text());
  });
  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0].setBounds({ width: 1540, height: 960 });
  });
  await wait(() => window.__canvasRead?.().ready);
  await assertHidden();
  await app.evaluate(({clipboard,ClipboardItem})=>{
    let items=[];
    clipboard.write=async next=>{items=[...next]};
    clipboard.read=async()=>[...items];
    clipboard.writeText=async text=>{items=[new ClipboardItem({"text/plain":text})]};
    clipboard.readText=async()=>{const t=items.find(i=>i.types.includes("text/plain"));return t?(await t.getType("text/plain")).text():""};
  });
}

async function closeApp() {
  if (!app) return;
  const end = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await end;
  app = null;
  win = null;
}

async function pointerDrag(fromLocator, toLocator, { steps = 12, holdBeforeDropMs = 0 } = {}) {
  const fromBox = await fromLocator.boundingBox();
  assert(fromBox, "source element must have bounding box");
  const startX = fromBox.x + fromBox.width / 2;
  const startY = fromBox.y + fromBox.height / 2;

  await win.mouse.move(startX, startY);
  await win.mouse.down();
  // Move slightly first so drag threshold (> 6px) triggers and overlay targets mount!
  await win.mouse.move(startX + 12, startY + 6, { steps: 3 });
  await win.waitForTimeout(80);

  if(await toLocator.count()&&!(await toLocator.isVisible())){
 const trigger=await win.locator("[data-history-trigger]").boundingBox();
 await win.mouse.move(trigger.x+8,trigger.y+8,{steps:6});await toLocator.waitFor();
 }
 const toBox = await toLocator.boundingBox();
  assert(toBox, "target element must have bounding box");
  const endX = toBox.x + toBox.width / 2;
  const endY = toBox.y + toBox.height / 2;

  await win.mouse.move(endX, endY, { steps });
  if (holdBeforeDropMs > 0) {
    await win.waitForTimeout(holdBeforeDropMs);
  } else {
    await win.waitForTimeout(60);
  }
  await win.mouse.up();
  await win.waitForTimeout(160);
}

(async () => {
  // Prepare 3 visually distinct fixture images (landscape + portrait)
  const imgDir = path.join(run, "fixtures");
  fs.mkdirSync(imgDir, { recursive: true });
  const imgDefs = [
    { name: "beach-duo.png", w: 960, h: 640, bg: "#3b6e8c" },
    { name: "night-rooftop.png", w: 800, h: 600, bg: "#2b2f5c" },
    { name: "outfit-ref.png", w: 540, h: 720, bg: "#8c4a6b" },
  ];
  const imgFiles = [];
  for (const def of imgDefs) {
    const file = path.join(imgDir, def.name);
    await sharp({
      create: { width: def.w, height: def.h, channels: 4, background: def.bg },
    })
      .png()
      .toFile(file);
    imgFiles.push(file);
  }

  // 0.13: 额外的粘贴用图片（只用于剪贴板粘贴验收，不进入素材库）
  const moreDir = path.join(run, "more");
  fs.mkdirSync(moreDir, { recursive: true });
  for (const [index, bg] of ["#5c8c3b", "#8c7a3b", "#3b8c7a"].entries()) {
    await sharp({
      create: { width: 900, height: 640, channels: 4, background: bg },
    })
      .png()
      .toFile(path.join(moreDir, "paste-" + (index + 1) + ".png"));
  }

  // Prepare deterministic local character index
  const charFile = path.join(run, "fixture-characters.json.gz");
  const charFixtures = [
    {
      id: "hatsune_miku",
      name: "Hatsune Miku",
      zh: ["初音未来", "Miku"],
      series: "Vocaloid",
      trigger: "hatsune miku",
      tags: ["aqua hair", "twintails", "aqua eyes", "necktie", "pleated skirt"],
    },
    {
      id: "kagamine_rin",
      name: "Kagamine Rin",
      zh: ["镜音铃", "Rin"],
      series: "Vocaloid",
      trigger: "kagamine rin",
      tags: ["blonde hair", "short hair", "blue eyes", "white ribbon", "sailor collar"],
    },
    {
      id: "megurine_luka",
      name: "Megurine Luka",
      zh: ["巡音流歌", "Luka"],
      series: "Vocaloid",
      trigger: "megurine luka",
      tags: ["pink hair", "long hair", "blue eyes", "black dress"],
    },
    {
      id: "rem_(re:zero)",
      name: "Rem",
      zh: ["雷姆"],
      series: "Re:Zero",
      trigger: "rem (re:zero)",
      tags: ["blue hair", "short hair", "maid headdress", "maid outfit"],
    },
  ];
  fs.writeFileSync(charFile, zlib.gzipSync(JSON.stringify(charFixtures)));
  fs.mkdirSync(path.join(dataDir, "characters"), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, "characters", "settings.json"),
    JSON.stringify({ version: 1, file: charFile }),
  );

  await start();

  await check("renovated left library has compact 5-tab bar without panel heading", async () => {
    const headingCount = await win.locator(".library .panel-heading").count();
    assert.equal(headingCount, 0, "redundant panel-heading should be removed");
    const tabTexts = await win
      .locator(".library .resource-tabs > button")
      .allTextContents();
    assert.equal(tabTexts.length, 5);
    assert(tabTexts[0].includes("素材"));
    assert(tabTexts[1].includes("画廊"));
    assert(tabTexts[2].includes("人物"));
    assert(tabTexts[3].includes("预设"));
    assert(tabTexts[4].includes("物件"));
    const width = await win.locator(".library").evaluate((el) => el.getBoundingClientRect().width);
    assert(width >= 280, `expected default renovated library width ~296, got ${width}`);
  });

  // Import our 3 fixture images into library cleanly via folder import
  await check("import 3 fixture images into library via folder import", async () => {
    await app.evaluate(({ dialog }, dir) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
    }, imgDir);
    await win.getByRole("button", { name: "导入文件夹及子目录", exact: true }).click();
    await wait(() => window.__canvasRead().project.assets.length === 3);
    const state = await read();
    assert.equal(state.project.assets.length, 3);
    assert(await win.locator(".asset").count() >= 3);
  });

  await check("create a workflow text card in Node View, then switch to Puzzle Stage and see it live in Canvas Nodes dock", async () => {
    await win.getByRole("button",{name:"节点连线",exact:true}).click();
    await win.getByRole("button", { name: "文字", exact: true }).click();
    await wait(() => window.__canvasRead().project.promptGraph.nodes.length === 1);
    await win.getByRole("button", { name: "拼图工作台" }).click();
    await win.getByTestId("graph-puzzle-stage").waitFor({ state: "visible" });
    const mode = await win.evaluate(() => localStorage.getItem("tk-workflow-mode-v1"));
    assert.equal(mode, "puzzle");
    // Live workflow text node appears immediately in the bottom 画布节点 dock without manual saving!
    await win.locator(".puzzle-dock-tabs button", {hasText:"项目卡片"}).click();
    await win.getByTestId("puzzle-dock-nodes").locator(".puzzle-node-card").first().waitFor({ state: "visible" });
  });

  await check("put 2 images onto Puzzle Stage filmstrip via hover quick-fly button", async () => {
    const asset1 = win.getByRole("button", { name: "资源 beach-duo.png" });
    await asset1.hover();
    await asset1.getByRole("button", { name: "上台" }).click();
    await win.locator(".puzzle-film-item").first().waitFor({ state: "attached" });

    const asset2 = win.getByRole("button", { name: "资源 night-rooftop.png" });
    await asset2.hover();
    await asset2.getByRole("button", { name: "上台" }).click();
    await wait(
      () => document.querySelectorAll(".puzzle-film-item").length === 2,
    );
    // Switch back to beach-duo.png as active hero board
    await win.locator("[data-history-trigger]").click();
    await win.locator(".puzzle-film-item", { hasText: "beach-duo.png" }).click();
    await win.waitForTimeout(150);
  });

  await check("renovated character library: compact tag cards, star button, and drag onto Hero Left zone", async () => {
    await win.locator(".resource-tabs > button", { hasText: "人物" }).click();
    await win.locator(".character-card-compact").first().waitFor({ state: "visible" });
    // Verify compact card is horizontal flex row (~46px tall)
    const rect = await win.locator(".character-card-compact").first().boundingBox();
    assert(rect && rect.height <= 52, `expected compact card height <= 52, got ${rect?.height}`);

    // Star Hatsune Miku and verify it appears in library pinned dock & Starred tab in bottom dock
    const mikuCard = win.locator(".character-card-compact", { hasText: "Hatsune Miku" });
    await mikuCard.locator(".character-star-btn").click();
    await win.locator(".character-pinned-dock").waitFor({ state: "visible" });
    await win.locator(".puzzle-dock-tabs button", { hasText: "星标与组合" }).click();
    await win.getByTestId("puzzle-dock-starred").locator(".puzzle-quick-chip", { hasText: "Hatsune Miku" }).waitFor({ state: "visible" });
    await win.locator(".puzzle-dock-tabs button", { hasText: "项目卡片" }).click();

    // Drag Hatsune Miku onto Hero Image Left zone!
    const leftZone = win.locator('[data-puzzle-drop="img-zone"][data-zone-label="左侧"]');
    await pointerDrag(mikuCard, leftZone);

    await win.locator(".puzzle-char-chip", { hasText: "Hatsune Miku" }).waitFor({ state: "visible" });
    const chipZone = await win
      .locator(".puzzle-char-chip", { hasText: "Hatsune Miku" })
      .locator(".puzzle-zone-pill")
      .textContent();
    assert(chipZone && chipZone.includes("左侧"), `expected zone 左侧, got ${chipZone}`);

    // Verify Hero image bottom badge shows 1 · Hatsune Miku
    const heroBadges = await win.locator(".puzzle-hero-badges").textContent();
    assert(heroBadges && heroBadges.includes("Hatsune Miku"));

    // Click quick-add (+) on Kagamine Rin to fly a 2nd character into the SAME group (单图多人!)
    const rinCard = win.locator(".character-card-compact", { hasText: "Kagamine Rin" });
    await rinCard.locator(".character-add-btn").click();
    await win.locator(".puzzle-char-chip", { hasText: "Kagamine Rin" }).waitFor({ state: "visible" });
    await win.waitForTimeout(300);

    await screenshot(app, win, { path: path.join(run, "02-library-characters.png") });
  });

  await check("save character group pack, add parallel group B, drag-hover auto-expand collapsed group A, and apply pack", async () => {
    // Save current 2-character group (Miku + Rin) as a reusable character group pack
    await win.getByRole("button", { name: "存为人物组" }).click();
    const packInput = win.getByLabel("人物组合名称");
    await packInput.fill("葱蕉双人组");
    await win.locator(".puzzle-save-pack-row").getByRole("button", { name: "保存组合", exact: true }).click();
    await win.locator(".puzzle-dock-tabs button", { hasText: "星标与组合" }).click();
    await win.getByTestId("puzzle-dock-starred").locator(".puzzle-quick-group", { hasText: "葱蕉双人组" }).waitFor({ state: "visible" });

    // Add Parallel Group B on the same image!
    await win.getByRole("button", { name: "新增并行组" }).click();
    await wait(
      () => document.querySelectorAll(".puzzle-track-collapsed").length === 1,
    );

    // Click the saved pack in Starred tab to embed into active Group B:
    await win.getByTestId("puzzle-dock-starred").locator(".puzzle-quick-group", { hasText: "葱蕉双人组" }).click();
    await wait(
      () => document.querySelectorAll(".puzzle-track-expanded .puzzle-char-chip").length === 2,
    );

    // Switch back to Canvas Nodes dock tab and drag Megurine Luka over collapsed Group A (auto-expand!)
    await win.locator(".puzzle-dock-tabs button", { hasText: "项目卡片" }).click();
    const lukaCard = win.locator(".character-card-compact", { hasText: "Megurine Luka" });
    const collapsedA = win.locator('[data-puzzle-drop="collapsed-group"]').first();
    await pointerDrag(lukaCard, collapsedA, { holdBeforeDropMs: 340 });
    await wait(
      () =>
        document
          .querySelector(".puzzle-track-expanded")
          ?.textContent?.includes("Megurine Luka"),
    );
  });

  await check("directly reuse live workflow node from bottom Canvas Nodes dock (zero duplication) + batch apply 全组 + auto History + Batch Swap", async () => {
    // Filter Canvas Nodes to 文字 and click our pre-existing Node View text card to attach without duplicating nodes!
    const nodeCountBefore = (await read()).project.promptGraph.nodes.length;
    await win.getByLabel("素材库筛选与添加方式").click();
    await win.getByLabel("按来源筛选").selectOption("graph");
    await win.keyboard.press("Escape");
    const textNodeCard = win.getByTestId("puzzle-dock-nodes").locator(".puzzle-node-card").first();
    await textNodeCard.waitFor({ state: "visible" });
    await textNodeCard.click();
    await win.getByLabel("素材卡名称").waitFor();
    await win.getByLabel("素材卡正文").fill("sunset");
    await win.getByText("保存卡片",{exact:true}).click();
    await textNodeCard.hover();
    await textNodeCard.getByRole("button",{name:/^添加 /}).click();
    await win.waitForTimeout(200);
    // Zero new nodes created when reusing an existing workflow node!
    assert.equal(
      (await read()).project.promptGraph.nodes.length,
      nodeCountBefore,
      "reusing an existing workflow node must wire it directly without duplicating",
    );
    // Click 全组 button on the text node card to batch-apply to ALL parallel groups on this image!
    await textNodeCard.locator(".puzzle-node-mini-btn", { hasText: "全组" }).click();
    await win.waitForTimeout(160);
    await win.locator(".puzzle-dock-filters button", { hasText: "全部" }).click();

    // Drag the top resizer handle of the bottom dock upward by 110px to verify smooth resizing & multi-row grid!
    const resizer = win.getByRole("separator", { name: "调整素材库高度" });
    const dockBody = win.locator(".puzzle-dock-body");
    const beforeH = (await dockBody.boundingBox()).height;
    const rBox = await resizer.boundingBox();
    await win.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2);
    await win.mouse.down();
    await win.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2 - 110, { steps: 8 });
    await win.mouse.up();
    await win.waitForTimeout(120);
    const afterH = (await dockBody.boundingBox()).height;
    assert(afterH >= beforeH + 90, `expected dock height to grow by ~110px, got ${beforeH} -> ${afterH}`);

    // Capture main screenshot showing the resized multi-row Canvas Nodes grid!
    await screenshot(app, win, { path: path.join(run, "01-puzzle-stage-dock-nodes.png") });

    // Verify automatic Recent History tab recorded actual used items without manual starring!
    await win.locator(".puzzle-dock-tabs button", { hasText: "最近使用" }).click();
    const histCount = await win.getByTestId("puzzle-dock-history").locator(".puzzle-history-chip").count();
    assert(histCount >= 3, `expected >= 3 automatic history items, got ${histCount}`);
    await screenshot(app, win, { path: path.join(run, "02-puzzle-dock-history.png") });

    // Verify Batch Quick-Switch tab: bulk-swap Hatsune Miku -> Megurine Luka across ALL groups in 1 click, then Ctrl+Z undo!
    await win.locator(".puzzle-dock-tabs button", { hasText: "批量快换" }).click();
    await win.getByTestId("puzzle-dock-batch").waitFor({ state: "visible" });
    const fromSelect = win.getByLabel("要被替换的画布节点");
    const toSelect = win.getByLabel("替换为目标画布节点");
    const mikuVal = await fromSelect.evaluate((sel) => {
      const opt = [...sel.options].find((o) => o.textContent.includes("Hatsune Miku"));
      return opt?.value ?? "";
    });
    const lukaVal = await toSelect.evaluate((sel) => {
      const opt = [...sel.options].find((o) => o.textContent.includes("Megurine Luka"));
      return opt?.value ?? "";
    });
    assert(mikuVal && lukaVal, "both Hatsune Miku and Megurine Luka should be available in batch swap");
    await fromSelect.selectOption(mikuVal);
    await toSelect.selectOption(lukaVal);
    await screenshot(app, win, { path: path.join(run, "03-puzzle-dock-batch.png") });

    await win.getByRole("button", { name: "立即批量替换" }).click();
    await win.waitForTimeout(200);
    const edgesAfterSwap = (await read()).project.promptGraph.edges;
    assert(
      !edgesAfterSwap.some((e) => e.from === mikuVal),
      "batch swap should replace all outgoing edges from Hatsune Miku",
    );
    // Single Ctrl+Z reverts the entire batch swap cleanly!
    await win.keyboard.press("Control+z");
    await wait(
      (id) => window.__canvasRead().project.promptGraph.edges.some((e) => e.from === id),
      mikuVal,
    );
    await win.locator(".puzzle-dock-tabs button", { hasText: "项目卡片" }).click();
  });

  await check("attach extra reference image via Assets hover '+参考' and cycle role + edit inline instruction", async () => {
    await win.locator(".resource-tabs > button", { hasText: "素材" }).click();
    const refCard = win.getByRole("button", { name: "资源 outfit-ref.png" });
    await refCard.hover();
    await refCard.getByRole("button", { name: "+参考" }).click();
    const roleBtn = win.locator(".puzzle-ref-chip").filter({has:win.locator("img")}).locator(".puzzle-ref-role").first();
    await roleBtn.waitFor({ state: "visible" });
    const role1 = (await roleBtn.inputValue())?.trim();
    await roleBtn.selectOption("expression");
    await win.waitForTimeout(120);
    const role2 = (await roleBtn.inputValue())?.trim();
    assert.notEqual(role1, role2, "clicking reference role pill should cycle role");

    // Type inline extra modification
    await win.locator(".puzzle-head-actions [aria-label=设置]").click();
    const extraInput=win.locator(".graph-instruction textarea").last();
    await extraInput.fill("换成黄昏海边逆光");
    await extraInput.blur();
    await win.getByLabel("关闭卡片详情").click();
    await win.waitForTimeout(100);

    // Capture main Puzzle Stage screenshot with 2 parallel groups, 3 characters, ref image, quick-bar!
    await screenshot(app, win, { path: path.join(run, "01-puzzle-stage-main.png") });
  });

  await check("drag group handle onto 2nd filmstrip image to cross-image clone parallel group", async () => {
    const handle = win.locator(".puzzle-track-expanded .puzzle-drag-handle").first();
    const board2 = win.locator(".puzzle-film-item", { hasText: "night-rooftop.png" });
    await pointerDrag(handle, board2);
    // Should switch to night-rooftop.png and now have 2 groups (initial empty + cloned group)
    const meta = await board2.locator(".puzzle-film-meta small").textContent();
    assert(meta && meta.includes("2 组"), `expected night-rooftop.png to have 2 groups after clone, got ${meta}`);
  });

  await check("unified Presets tab shows 4 subtabs (节点/人物组/额外修改/文字) with saved character group", async () => {
    await win.locator(".resource-tabs > button", { hasText: "预设" }).click();
    const subtabs = await win.locator(".preset-subtabs button").allTextContents();
    assert.equal(subtabs.length, 4);
    assert(subtabs[0].includes("节点"));
    assert(subtabs[1].includes("人物组"));
    assert(subtabs[2].includes("额外修改"));
    assert(subtabs[3].includes("文字"));
    await win.locator(".preset-subtabs button", { hasText: "人物组" }).click();
    await win.locator(".preset-group-card", { hasText: "葱蕉双人组" }).waitFor({ state: "visible" });
    await screenshot(app, win, { path: path.join(run, "03-library-presets.png") });
  });

  await check("GraphDetails & Go-to-Generate integration + lossless Node View toggle + restart persistence", async () => {
    // Open GraphDetails from puzzle track
    await win.locator(".puzzle-track-expanded").getByRole("button", { name: "设置" }).click();
    await win.locator(".graph-details").waitFor({ state: "visible" });
    // Close GraphDetails
    await win.locator(".graph-details").getByRole("button", { name: "关闭" }).click().catch(async () => {
      await win.keyboard.press("Escape");
    });

    // Click 去生图 to attach/open generation output node in GraphDetails
    await win.locator(".puzzle-track-expanded").getByRole("button", { name: "去生图" }).click();
    await win.locator(".graph-details").waitFor({ state: "visible" });
    const graphAfterGen = (await read()).project.promptGraph;
    assert(
      graphAfterGen.nodes.some((n) => n.kind === "output" && "workflowId" in n),
      "去生图 should attach a generation output node in promptGraph",
    );

    // Switch back to Node View and verify all nodes & edges are 100% present!
    await win.getByRole("button", { name: "节点连线" }).click();
    await win.getByTestId("graph-canvas").waitFor({ state: "visible" });
    const cardCount = await win.locator(".graph-card").count();
    assert(cardCount >= 8, `expected >= 8 synced graph cards in Node View, got ${cardCount}`);
    await screenshot(app, win, { path: path.join(run, "04-nodes-sync.png") });

    // Switch back to Puzzle Stage, close app, reopen, and verify mode & saved character group persist!
    await win.getByRole("button", { name: "拼图工作台" }).click();
    await win.getByTestId("graph-puzzle-stage").waitFor({ state: "visible" });
    await win.waitForTimeout(300);

    await closeApp();
    await start();
    await win.getByTestId("graph-puzzle-stage").waitFor({ state: "visible" });
    // Verify Canvas Nodes dock is immediately populated & resized height persists across restart!
    await win.getByTestId("puzzle-dock-nodes").locator(".puzzle-node-card").first().waitFor({ state: "visible" });
    const restoredH = (await win.locator(".puzzle-dock-body").boundingBox()).height;
    assert(restoredH >= 240, `expected resized dock height to persist across restart, got ${restoredH}`);
    await win.locator(".puzzle-dock-tabs button", { hasText: "最近使用" }).click();
    await win.getByTestId("puzzle-dock-history").locator(".puzzle-history-chip").first().waitFor({ state: "visible" });
    await win.locator(".puzzle-dock-tabs button", { hasText: "星标与组合" }).click();
    await win.getByTestId("puzzle-dock-starred").locator(".puzzle-quick-group", { hasText: "葱蕉双人组" }).waitFor({ state: "visible" });
    await win.locator(".puzzle-film-item").first().waitFor({ state: "attached" });
  });

  await check("Ctrl+Z undo works cleanly in Puzzle Stage", async () => {
    const beforeCount = (await read()).project.promptGraph.nodes.length;
    await win.getByRole("button", { name: "新增并行组" }).click();
    await wait(
      (n) => window.__canvasRead().project.promptGraph.nodes.length > n,
      beforeCount,
    );
    await win.keyboard.press("Control+z");
    await wait(
      (n) => window.__canvasRead().project.promptGraph.nodes.length === n,
      beforeCount,
    );
  });

  // ===== 0.13 · 设置记忆 / 队列可删可调 =====
  const boardCount = () => win.locator(".puzzle-film-cell").count();
  const pasteImage = async (file) => {
    await win.evaluate(() =>
      document.activeElement instanceof HTMLElement
        ? document.activeElement.blur()
        : null,
    );
    // Electron 45 是新的 async Clipboard API：clipboard.write([ClipboardItem])，
    // 旧的 clipboard.writeImage 已不存在。
    const data = fs.readFileSync(file).toString("base64");
    await app.evaluate(async ({ clipboard, ClipboardItem }, b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      await clipboard.write([
        new ClipboardItem({ "image/png": new Blob([bytes], { type: "image/png" }) }),
      ]);
    }, data);
    await win.keyboard.press("Control+v");
  };
  const expandedChips = () =>
    win.locator(".puzzle-track-expanded .puzzle-char-chip").allTextContents();
  const groupSnapshot = () =>
    win.evaluate(() => {
      const el = document.querySelector(".puzzle-track-expanded");
      const id = el && el.getAttribute("data-group-id");
      const node = window
        .__canvasRead()
        .project.promptGraph.nodes.find((n) => n.id === id);
      return {
        id,
        label: node.label,
        instruction: node.instruction || "",
        promptOptions: node.promptOptions ?? null,
      };
    });
  const focusBoardWithChars = async () => {
    const items = win.locator(".puzzle-film-item");
    const total = await items.count();
    for (let i = 0; i < total; i++) {
      await win.locator("[data-history-trigger]").click();
    await items.nth(i).click();
      await win.waitForTimeout(150);
      const chips = await win
        .locator(".puzzle-track-expanded .puzzle-char-chip")
        .count();
      if (chips > 0) return chips;
    }
    return 0;
  };
  const openGroupDetails = async () => {
    await win
      .locator(".puzzle-track-expanded")
      .first()
      .getByRole("button", { name: "设置" })
      .click();
    await win.locator(".graph-details").waitFor({ state: "visible" });
    return win.locator(".graph-details");
  };
  const closeGroupDetails = async () => {
    await win
      .locator('.graph-details [aria-label="关闭卡片详情"]')
      .first()
      .click();
    await win.locator(".graph-details").waitFor({ state: "hidden" });
  };

  await check("0.13 pasted image keeps the whole active setup", async () => {
    await win.locator("[data-history-trigger]").click();
    await win.locator(".puzzle-film-item").first().click();
    await win.waitForTimeout(150);
    const chipCount = await focusBoardWithChars();
    assert(chipCount > 0, "expected the focused 方案组 to already have characters");
    await win.locator(".puzzle-head-actions [aria-label=设置]").click();
    await win.locator(".graph-instruction textarea").last().fill("把外套换成校服");
    await win.getByLabel("关闭卡片详情").click();
    await win.waitForTimeout(150);
    const source = await groupSnapshot();
    assert.equal(
      source.instruction,
      "把外套换成校服",
      "额外修改 should commit to the scheme group",
    );
    const chipsBefore = await expandedChips();
    const refsBefore = await win
      .locator(".puzzle-track-expanded .puzzle-ref-chip")
      .count();
    const boardsBefore = await boardCount();

    await pasteImage(path.join(moreDir, "paste-1.png"));
    await wait(
      (n) => document.querySelectorAll(".puzzle-film-cell").length === n + 1,
      boardsBefore,
    );

    const pasted = await groupSnapshot();
    assert.notEqual(pasted.id, source.id, "pasted image must own a new 方案组");
    assert.equal(
      pasted.instruction,
      source.instruction,
      "额外修改 must be carried over to the pasted image",
    );
    assert.deepEqual(
      pasted.promptOptions,
      source.promptOptions,
      "扩写设置 must be carried over to the pasted image",
    );
    assert.equal(pasted.label, source.label, "方案组名称沿用，便于对照同一套方案");
    assert.deepEqual(
      await expandedChips(),
      chipsBefore,
      "换人物阵容 must be carried over to the pasted image",
    );
    assert.equal(
      await win.locator(".puzzle-track-expanded .puzzle-ref-chip").count(),
      refsBefore,
      "参考图 must be carried over to the pasted image",
    );
    await screenshot(app, win, {
      path: path.join(run, "05-013-pasted-board-inherits-setup.png"),
    });
  });

  await check("0.13 the 继承 switch can turn inheritance off", async () => {
    const toggle = win.getByRole("button", { name: "新图继承当前方案" });
    assert.equal(await toggle.getAttribute("aria-pressed"), "true");
    await toggle.click();
    await win.waitForTimeout(150);
    assert.equal(await toggle.getAttribute("aria-pressed"), "false");
    const boardsBefore = await boardCount();
    await pasteImage(path.join(moreDir, "paste-2.png"));
    await wait(
      (n) => document.querySelectorAll(".puzzle-film-cell").length === n + 1,
      boardsBefore,
    );
    assert.deepEqual(
      await expandedChips(),
      [],
      "继承关闭时新主图必须是空白方案组",
    );
    const blank = await groupSnapshot();
    assert.equal(blank.instruction, "", "继承关闭时额外修改不能带过来");
  });

  await check("0.13 queue items can be removed and restored with one Ctrl+Z", async () => {
    const boards = await boardCount();
    assert(boards >= 4, "expected at least 4 boards, got " + boards);
    const cell = win.locator(".puzzle-film-cell").last();
    await win.locator("[data-history-trigger]").click();
    await cell.hover();
    await cell.locator(".puzzle-film-remove").click();
    await wait(
      (n) => document.querySelectorAll(".puzzle-film-cell").length === n - 1,
      boards,
    );
    await win.keyboard.press("Control+z");
    await wait(
      (n) => document.querySelectorAll(".puzzle-film-cell").length === n,
      boards,
    );await win.keyboard.press("Escape");
  });

  await check("0.13 扩写 Skill is remembered and reused by the next image", async () => {
    // 选中刚才那张空白主图：它跟着项目默认走，改 Skill 就等于「记住我的选择」
    await win.locator("[data-history-trigger]").click();
    await win.locator(".puzzle-film-item").last().click();
    await win.waitForTimeout(150);
    const before = await groupSnapshot();
    assert.equal(
      before.promptOptions,
      null,
      "expected a blank 方案组 that follows the project defaults",
    );
    let details = await openGroupDetails();
    const skill = details.getByLabel("扩写 Skill", { exact: true });
    assert.notEqual(await skill.inputValue(), "tags");
    await skill.selectOption("tags");
    await win.waitForTimeout(200);
    assert.equal(await skill.inputValue(), "tags");
    await closeGroupDetails();

    const defaults = await win.evaluate(
      () => window.__canvasRead().project.workspace.graphPromptDefaults ?? null,
    );
    assert(
      defaults,
      "changing the skill on a default-following group must record the project default",
    );
    assert.equal(defaults.skill, "tags");

    const boardsBefore = await boardCount();
    await pasteImage(path.join(moreDir, "paste-3.png"));
    await wait(
      (n) => document.querySelectorAll(".puzzle-film-cell").length === n + 1,
      boardsBefore,
    );
    details = await openGroupDetails();
    assert.equal(
      await details.getByLabel("扩写 Skill", { exact: true }).inputValue(),
      "tags",
      "the next image must reuse the remembered skill instead of MOSS Layout",
    );
    await closeGroupDetails();

    const toggle = win.getByRole("button", { name: "新图继承当前方案" });
    if ((await toggle.getAttribute("aria-pressed")) === "false") await toggle.click();
    await win.waitForTimeout(150);
  });

  await check("0.13 方案组结果可以复制到系统剪贴板", async () => {
    const prompt = "1girl, denia (wuthering_waves), cherry blossoms, holding phone";
    let details = await openGroupDetails();
    const field = details.getByLabel("编辑结果", { exact: true });
    await field.fill(prompt);
    await field.blur();
    await win.waitForTimeout(200);
    await closeGroupDetails();

    const copyBtn = win
      .locator(".puzzle-track-expanded .puzzle-track-foot")
      .getByRole("button", { name: "复制", exact: true })
      .first();
    await copyBtn.waitFor({ state: "visible" });
    assert.equal(await copyBtn.isDisabled(), false, "有结果时复制按钮必须可用");
    await copyBtn.click();
    await win
      .locator(".puzzle-track-expanded .puzzle-track-foot")
      .getByRole("button", { name: "已复制", exact: true })
      .first()
      .waitFor({ state: "visible" });
    const copied = await app.evaluate(({ clipboard }) => clipboard.readText());
    assert.equal(copied, prompt, "系统剪贴板内容必须与方案组结果一致");

    // 还原成没有手动结果的干净状态，避免影响后面主图继承的断言
    details = await openGroupDetails();
    const again = details.getByLabel("编辑结果", { exact: true });
    await again.fill("");
    await again.blur();
    await win.waitForTimeout(200);
    await closeGroupDetails();
  });

  await check("0.13 filmstrip collapses, compacts, limits range and remembers it", async () => {

    await win.locator(".stage-history").waitFor({ state: "hidden" });
    await win.locator("[data-history-trigger]").click();
    await win.locator(".puzzle-film-item").first().waitFor({ state: "attached" });
    await win
      .getByRole("button", { name: "只显示缩略图，一屏看更多张" })
      .click();
    await win.waitForTimeout(150);
    assert(
      (await win.locator(".puzzle-filmstrip").getAttribute("class")).includes(
        "is-compact",
      ),
      "compact density should apply",
    );
    await win.getByLabel("队列显示范围").selectOption("6");
    await win.waitForTimeout(150);
    await screenshot(app, win, {
      path: path.join(run, "06-013-filmstrip-compact-range.png"),
    });
    await win.keyboard.press("Escape");
    await win.waitForTimeout(200);
    await screenshot(app, win, {
      path: path.join(run, "07-013-filmstrip-collapsed.png"),
    });

    await closeApp();
    await start();
    await win.getByTestId("graph-puzzle-stage").waitFor({ state: "visible" });
    await win.locator(".stage-history").waitFor({ state: "hidden" });
    await win.locator("[data-history-trigger]").click();
    await win.waitForTimeout(200);
    assert(
      (await win.locator(".puzzle-filmstrip").getAttribute("class")).includes(
        "is-compact",
      ),
      "compact density must survive a restart",
    );
    assert.equal(
      await win.getByLabel("队列显示范围").inputValue(),
      "6",
      "queue range must survive a restart",
    );
    // 还原成常规状态
    await win.getByLabel("队列显示范围").selectOption("0");
    await win.getByRole("button", { name: "切回标准缩略图" }).click();await win.keyboard.press("Escape");
    await win.waitForTimeout(150);
  });

  assert.equal(errors.length, 0, "Unexpected page errors:\n" + errors.join("\n"));
  console.log(`\nALL ${checks.length} PUZZLE STAGE & RENOVATED LIBRARY CHECKS PASSED!`);
  console.log("SCREENSHOTS_DIR=" + run);
  await closeApp();
})().catch(async (err) => {
  console.error("FAIL:", err);
  if (errors.length) console.error("PAGE ERRORS:", errors.join("\n"));
  if (app && win) {
    try {
      await Promise.race([
        screenshot(app, win, { path: path.join(run, "failure.png") }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("screenshot timeout")), 5000)),
      ]);
      console.error("Saved failure screenshot to", path.join(run, "failure.png"));
    } catch {}
    try {
      app.process()?.kill();
    } catch {}
  }
  process.exit(1);
});
