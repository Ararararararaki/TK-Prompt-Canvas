const { _electron } = require("playwright");
const sharp = require("sharp");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const run = path.join(root, "test-results", "integrations-" + Date.now());
assert(run.startsWith(path.join(root, "test-results") + path.sep));
fs.mkdirSync(run, { recursive: true });
const checks = [],
  errors = [];
let app, win;
async function check(label, fn) {
  await fn();
  checks.push(label);
  console.log("PASS " + label);
}
const read = () => win.evaluate(() => window.__canvasRead());
(async () => {
  const source = path.join(run, "originals"),
    nested = path.join(source, "sub", "deep");
  fs.mkdirSync(nested, { recursive: true });
  const png = await sharp({
    create: { width: 80, height: 60, channels: 3, background: "#657c89" },
  })
    .png()
    .toBuffer();
  const files = [];
  for (let i = 0; i < 610; i++) {
    const f = path.join(
      i % 2 ? source : nested,
      `batch-${String(i).padStart(4, "0")}.png`,
    );
    fs.writeFileSync(f, png);
    files.push(f);
  }
  fs.writeFileSync(path.join(nested, "broken.png"), "not an image");
  fs.writeFileSync(path.join(nested, "notes.txt"), "never imported");
  const hash = crypto.createHash("sha256").update(png).digest("hex");
  const env = { ...process.env, TK_CANVAS_DATA: path.join(run, "data") };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.TK_CANVAS_TEST_EXE;
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
    timeout: 30000,
  });
  win = await app.firstWindow();
  app.process().stderr.on("data", (data) => {
    const text = data.toString();
    if (text.includes("TK-ASSET")) console.log(text.trim());
  });
  win.on("pageerror", (e) => errors.push(String(e)));
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, source);
  await check(
    "Native folder action recursively catalogs 610 images, isolates corrupt input and keeps canvas empty",
    async () => {
      await win
        .getByRole("button", { name: "导入文件夹及子目录", exact: true })
        .click();
      await win.waitForFunction(
        () => window.__canvasRead().project.assets.length === 610,
        null,
        { timeout: 60000 },
      );
      const s = await read();
      assert.equal(s.project.nodes.length, 0);
      assert(s.project.assets.some((a) => a.path.includes("deep")));
      await win
        .getByTestId("folder-progress")
        .getByText("导入完成", { exact: true })
        .waitFor();
      await win.getByRole("button", { name: "导入详情", exact: true }).click();
      assert.match(
        await win.getByTestId("folder-progress").textContent(),
        /1 项失败/,
      );
    },
  );
  await check(
    "Virtual asset list limits DOM and renders correct rows after scroll",
    async () => {
      assert((await win.locator(".asset-virtual .asset").count()) < 40);
      await win
        .locator(".asset-scroll")
        .evaluate((el) => (el.scrollTop = el.scrollHeight));
      await win
        .getByRole("button", { name: "资源 batch-0608.png", exact: true })
        .waitFor();
      assert((await win.locator(".asset-virtual .asset").count()) < 40);
    },
  );
  await check(
    "Search, range selection and add-to-canvas use actual scene commands with undo",
    async () => {
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("batch-060");
      await win
        .getByRole("button", { name: "选择当前结果", exact: true })
        .click();
      await win
        .getByRole("button", { name: "将 10 张加入画布", exact: true })
        .click();
      await win.waitForFunction(
        () => window.__canvasRead().project.nodes.length === 10,
      );
      await win.keyboard.press("Control+z");
      await win.waitForFunction(
        () => window.__canvasRead().project.nodes.length === 0,
      );
      await win
        .getByRole("textbox", { name: "搜索资源", exact: true })
        .fill("");
      await win.screenshot({ path: path.join(run, "recursive-import.png") });
    },
  );
  await check("All source hashes remain unchanged", async () => {
    for (const f of files)
      assert.equal(
        crypto.createHash("sha256").update(fs.readFileSync(f)).digest("hex"),
        hash,
      );
    assert.equal(
      fs.readFileSync(path.join(nested, "notes.txt"), "utf8"),
      "never imported",
    );
  });
  await check(
    "MOSS editor validates canvas, compiles precise text and exports model-only JSON",
    async () => {
      await win.getByRole("button", { name: "提示词", exact: true }).click();
      await win.getByRole("button", { name: "全局描述", exact: true }).click();
      await win
        .getByRole("textbox", { name: "卡片内容", exact: true })
        .fill("你好，世界\n第二行");
      await win
        .getByRole("textbox", { name: "对象外观描述", exact: true })
        .fill("深绿色中文标题，清晰的书法笔触");
      await win
        .getByRole("textbox", { name: "全局提示词", exact: true })
        .fill("米白色背景，留白充足的中文海报");
      await win
        .getByRole("button", { name: "MOSS Layout", exact: true })
        .click();
      await win
        .getByRole("button", {
          name: "将输出画布调整为 1200 × 912",
          exact: true,
        })
        .click();
      await win
        .getByTestId("moss-panel")
        .getByText("可编译 · 1 个区域", { exact: true })
        .waitFor();
      const compiled = JSON.parse(
        await win.getByTestId("moss-output").textContent(),
      );
      assert.equal(compiled.bbox_format, "yxyx");
      assert.equal(compiled.bbox_coord_space, "abs_centralized");
      assert.equal(compiled.items[0].label, "text");
      assert.equal(compiled.items[0].text, "你好，世界\n第二行");
      assert.deepEqual(Object.keys(compiled).sort(), [
        "bbox_coord_space",
        "bbox_format",
        "items",
        "summary",
      ]);
      const output = path.join(run, "moss-model-prompt.json");
      await app.evaluate(({ dialog }, file) => {
        dialog.showSaveDialog = async () => ({
          canceled: false,
          filePath: file,
        });
      }, output);
      await win
        .getByRole("button", { name: "导出 MOSS JSON", exact: true })
        .click();
      await win.waitForFunction(() =>
        document.querySelector(".toast")?.textContent?.includes("已导出"),
      );
      assert.deepEqual(JSON.parse(fs.readFileSync(output, "utf8")), compiled);
      await win.screenshot({ path: path.join(run, "moss-layout.png") });
    },
  );
  await check(
    "Live Toolkit library, exact LoRA weights, reorder, disable and persistent groups",
    async () => {
      await win
        .getByRole("button", { name: "生成工作室与 LoRA", exact: true })
        .click();
      await win.getByTestId("lora-card").first().waitFor({ timeout: 20000 });
      await win
        .getByRole("textbox", { name: "搜索 LoRA", exact: true })
        .fill("Turbo-ANIMA.safetensors");
      await win
        .getByTestId("lora-card")
        .first()
        .getByRole("button", { name: /添加 LoRA/ })
        .click();
      await win
        .getByRole("button", { name: "读取信息与预览", exact: true })
        .click();
      await win.waitForFunction(
        () =>
          [...document.querySelectorAll(".lora-card-image img")].some(
            (img) => img.naturalWidth > 0,
          ),
        null,
        { timeout: 55000 },
      );
      await win.screenshot({ path: path.join(run, "lora-real-preview.png") });
      const selectedId = (
        await win.evaluate(() => window.desktop.loraLibrary())
      ).resources.find((r) => r.path === "Turbo-ANIMA.safetensors").id;
      await app.evaluate(({ dialog }, file) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [file],
        });
      }, files[0]);
      await win
        .getByRole("button", { name: "选择本地预览图", exact: true })
        .click();
      await win.waitForFunction(
        () =>
          [...document.querySelectorAll(".lora-card-image img")].some(
            (img) => img.naturalWidth === 80,
          ),
        null,
        { timeout: 10000 },
      );
      assert(
        fs.existsSync(
          path.join(
            run,
            "data",
            "generation",
            "preview-overrides",
            selectedId + ".webp",
          ),
        ),
      );
      await win
        .getByRole("spinbutton", { name: "LoRA 1 模型权重", exact: true })
        .fill("0.55");
      await win
        .getByRole("spinbutton", { name: "LoRA 1 模型权重", exact: true })
        .press("Tab");
      assert.equal((await read()).project.generation.loraStack[0].weight, 0.55);
      assert.equal(
        (await read()).project.generation.loraStack[0].clipWeight,
        0.55,
      );
      await win
        .getByRole("textbox", { name: "搜索 LoRA", exact: true })
        .fill("anima-rl");
      await win
        .getByTestId("lora-card")
        .first()
        .getByRole("button", { name: /添加 LoRA/ })
        .click();
      await win
        .getByRole("button", { name: "上移 LoRA 2", exact: true })
        .click();
      await win
        .getByRole("checkbox", { name: "启用 LoRA 2", exact: true })
        .uncheck();
      const stack = (await read()).project.generation.loraStack;
      assert.equal(stack[1].weight, 0.55);
      assert.equal(stack[1].enabled, false);
      await win
        .getByRole("textbox", { name: "LoRA 组名称", exact: true })
        .fill("Canvas QA group");
      await win.getByRole("button", { name: "另存组", exact: true }).click();
      await win
        .getByRole("combobox", { name: "已保存 LoRA 组", exact: true })
        .getByRole("option", { name: "Canvas QA group · 2", exact: true })
        .waitFor({ state: "attached" });
      const cfg = JSON.parse(
        fs.readFileSync(
          path.join(run, "data", "generation", "library.json"),
          "utf8",
        ),
      );
      assert.deepEqual(cfg.groups[0].items, stack);
      await win.getByRole("button", { name: "关闭面板", exact: true }).click();
      await win
        .getByRole("button", { name: "生成工作室与 LoRA", exact: true })
        .click();
      await win.getByTestId("lora-card").first().waitFor();
      await win
        .getByRole("combobox", { name: "已保存 LoRA 组", exact: true })
        .selectOption(cfg.groups[0].id);
      assert.deepEqual((await read()).project.generation.loraStack, stack);
      await win.screenshot({ path: path.join(run, "lora-stack.png") });
      await win
        .getByRole("button", { name: "工作流与提交预览", exact: true })
        .click();
      await win
        .getByRole("button", { name: "最近工作流", exact: true })
        .click();
      await win
        .getByRole("combobox", { name: "ComfyUI 最近工作流", exact: true })
        .waitFor();
      await win.getByRole("button", { name: "读取", exact: true }).click();
      await win
        .getByRole("button", { name: "生成提交预览", exact: true })
        .click();
      await win.locator(".workflow-plan-status").waitFor({ timeout: 20000 });
      assert(
        await win
          .getByRole("button", { name: "确认发送到 ComfyUI", exact: true })
          .isDisabled(),
      );
      await win.screenshot({
        path: path.join(run, "workflow-live-preview.png"),
      });
      await win.getByRole("button", { name: "关闭面板", exact: true }).click();
    },
  );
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
  if (win) {
    console.log(
      await win
        .locator(".asset-scroll")
        .evaluate((el) => ({
          height: el.clientHeight,
          scroll: el.scrollTop,
          total: el.scrollHeight,
          parent: el.parentElement.clientHeight,
          visible: [...el.querySelectorAll(".asset")].map((e) =>
            e.getAttribute("aria-label"),
          ),
        }))
        .catch(String),
    );
    await win
      .screenshot({ path: path.join(run, "failure.png") })
      .catch(() => {});
  }
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
