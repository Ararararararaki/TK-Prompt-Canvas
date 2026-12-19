const capture = require("./test-capture.cjs");
const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");
const root = path.resolve(__dirname, "..");
const run = fs.mkdtempSync(path.join(root, "test-results", "stage-cards-"));
const data = path.join(run, "data");
fs.mkdirSync(data);
const exe = process.env.TK_CANVAS_TEST_EXE;
const old = process.env.TK_CANVAS_TEST_LEGACY;
let app, win;
const errors = [];
const read = () => win.evaluate(() => window.__canvasRead().project);
const button = (name) => win.getByRole("button", { name, exact: true });
const click = async (name) => button(name).first().click({ timeout: 8000 });
const shot = (name) =>
  capture(app, win, { path: path.join(run, name + ".png") });
const label = (name) => win.getByLabel(name, { exact: true });
const tile = (name) =>
  win.locator(".material-tile").filter({ hasText: name }).first();
const digest = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const size = (width, height) =>
  app.evaluate(
    ({ BrowserWindow }, size) =>
      BrowserWindow.getAllWindows()[0].setContentSize(...size),
    [width, height],
  );
async function start() {
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  win = await app.firstWindow();
  win.setDefaultTimeout(10000);
  win.on("pageerror", (e) => errors.push(String(e)));
  await win.waitForFunction(() => window.__canvasRead?.().ready, null, {
    timeout: 120000,
  });
  assert(
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().every(
        (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
      ),
    ),
  );
  await size(1366, 768);
  await win.locator(".puzzle-stage").waitFor();
}
async function close() {
  const end = app.waitForEvent("close");
  await click("关闭");
  await end;
  app = null;
}
let fixture;
async function main() {
  console.log(run);
  if (process.env.TK_STAGE_FIXTURE) {
    const info = await (
      await fetch("http://127.0.0.1:8188/object_info")
    ).json();
    const icon = await require("sharp")(path.join(root, "build/icon.svg"))
      .resize(128, 128)
      .png()
      .toBuffer();
    fixture = require("node:http").createServer(async (req, res) => {
      const send = (v) => {
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(v));
      };
      if (req.url === "/object_info") return send(info);
      if (req.url === "/prompt") {
        let body = "";
        for await (const chunk of req) body += chunk;
        assert(JSON.parse(body).prompt["49"]);
        return send({ prompt_id: "test-image" });
      }
      if (req.url === "/history/test-image")
        return send({
          "test-image": {
            outputs: {
              49: { images: [{ filename: "fixture.png", type: "output" }] },
            },
          },
        });
      if (req.url.startsWith("/view?")) {
        res.setHeader("Content-Type", "image/png");
        return res.end(icon);
      }
      if (req.url === "/anima/panel_scan/list")
        return send({
          files: ["MOSS-A.safetensors", "MOSS-B.safetensors"].map((name) => ({
            name,
            path: path.join(data, name),
            size: 0,
          })),
        });
      if (req.url === "/anima/meta")
        return send({
          loraGroups: [
            { name: "原组", loras: [{ name: "MOSS-A", weight: 0.7 }] },
          ],
        });
      send({});
    });
    await new Promise((ok) => fixture.listen(0, "127.0.0.1", ok));
    fs.mkdirSync(path.join(data, "generation"));
    fs.writeFileSync(
      path.join(data, "generation/library.json"),
      JSON.stringify({
        version: 1,
        groups: [],
        comfyUrl: "http://127.0.0.1:" + fixture.address().port,
      }),
    );
  }
  await start();
  if (process.env.TK_STUDIO_SAMPLE) {
    await click("生成工作室与 LoRA");
    const paste = label("LoRA 快捷读取");
    await paste.click({ timeout: 35000 });
    await paste.evaluate((el, raw) => {
      const data = new DataTransfer();
      data.setData("text/plain", raw);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, process.env.TK_STUDIO_SAMPLE);
    const n = process.env.TK_STUDIO_SAMPLE.match(/<lora:/gi).length;
    await win.waitForFunction(
      (n) => window.__canvasRead().project.generation.loraStack.length === n,
      n,
    );
    await shot("studio-tags");
    await win.locator(".sl-paste").getByText("撤销导入").click();
    assert.equal((await read()).generation.loraStack.length, 0);
    await win.keyboard.press("Escape");
    await close();
    console.log("PASS generation studio paste and undo");
    return;
  }
  await click("空白创作");
  await win.getByRole("button", { name: /主图历史/ }).click();
  await win.locator(".stage-history .puzzle-film-item").first().click();
  await click("生图参数");
  const panel = win.locator(".stage-gen");
  const model = panel.getByLabel("扩散模型");
  await panel.locator(".sg-model summary").click();
  await model.waitFor({ timeout: 35000 });
  const heal = "moss_image_heal_int8_convrot.safetensors";
  await model.selectOption(heal);
  await panel.locator(".sg-model summary").click();
  await label("生图正向提示词").fill("a tea cup on a table");
  if (process.env.TK_LORA_SAMPLE) {
    const raw = process.env.TK_LORA_SAMPLE;
    const input = label("LoRA 快捷读取");
    await input.click();
    await input.evaluate((el, text) => {
      const data = new DataTransfer();
      data.setData("text/plain", text);
      el.dispatchEvent(
        new ClipboardEvent("paste", {
          clipboardData: data,
          bubbles: true,
          cancelable: true,
        }),
      );
    }, raw);
    const n = raw.match(/<lora:/gi).length;
    const active = raw
      .split(">")
      .filter((v) => v.includes("<lora:") && !v.endsWith(":0.00")).length;
    assert.equal(await panel.locator(".sl-row").count(), n);
    assert.equal(
      await panel.locator(".sl-row[data-off=false]").count(),
      active,
    );
    await shot("imported");
    await click("预览生图参数");
    await panel.locator(".sg-plan summary").waitFor({ timeout: 35000 });
    const graph = JSON.parse(await panel.locator("pre").textContent());
    assert.equal(graph[105].inputs.lora_syntax.split("\n").length, active);
    console.log(
      "PASS pasted",
      n,
      "submitted in preview",
      active,
      await panel.locator(".sg-bottom [role=status]").innerText(),
    );
    await close();
    await start();
    await click("生图参数");
    await click("编辑权重与存组");
    await win
      .locator(".stage-gen")
      .getByLabel("LoRA 快捷读取")
      .waitFor({ timeout: 35000 });
    assert.equal(await win.locator(".stage-gen .sl-row").count(), n);
    console.log("PASS restored pasted stack");
    await close();
    return;
  }
  let expected;
  if (process.env.TK_TEST_LORA) {
    const group = label("LoRA 组");
    if (fixture) {
      const paste = label("LoRA 快捷读取");
      const sendTags = (raw) =>
        paste.evaluate((el, raw) => {
          const data = new DataTransfer();
          data.setData("text/plain", raw);
          el.dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: data,
              bubbles: true,
              cancelable: true,
            }),
          );
        }, raw);
      await sendTags("<lora:MOSS-B:0.00> <lora:MOSS-A:0.60:0.40>");
      assert.equal(await panel.locator(".sl-row").count(), 2);
      assert.equal(await label("启用 MOSS-B.safetensors").isChecked(), false);
      assert.equal(
        await label("CLIP 权重 MOSS-A.safetensors").inputValue(),
        "0.4",
      );
      await label("追加 / 更新同名").check();
      await sendTags("<lora:MOSS-B:0.8> <lora:unknown:1>");
      assert.equal(await panel.locator(".sl-row").count(), 2);
      assert.equal(await label("启用 MOSS-B.safetensors").isChecked(), true);
      await panel.getByText(/unknown.*文件缺失/).waitFor();
      await click("撤销导入");
      assert.equal(await label("启用 MOSS-B.safetensors").isChecked(), false);
      console.log("PASS paste tags and merge");
    }

    if (fixture) await group.selectOption("toolkit-0");
    await click("添加 LoRA");
    await label("搜索已有 LoRA").fill("moss");
    const results = panel.locator(".sl-results button:not(:disabled)");
    await results.first().waitFor();
    const name = async () =>
      (await results.first().getAttribute("aria-label")).slice(
        "添加 LoRA ".length,
      );
    const first = fixture ? "MOSS-A.safetensors" : await name();
    if (!fixture) await results.first().click();
    const next = await name();
    await results.first().click();
    await click("完成");
    await click("上移 " + next);
    await label("模型权重 " + next).fill("0.65");
    await label("CLIP 权重 " + next).fill("0.4");
    await label("启用 " + first).uncheck();
    await label("新 LoRA 组名").fill("测试混合");
    await click("另存为新组");
    await panel.getByText("已保存到 Canvas · 测试混合").waitFor();
    const id = await group.inputValue();
    await click("移除 " + first);
    await click("保存修改");
    await panel.getByText("已保存到 Canvas · 测试混合").waitFor();
    await group.selectOption("");
    await group.selectOption(id);
    assert.equal(await panel.locator(".sl-row").count(), 1);
    assert.equal(await label("模型权重 " + next).inputValue(), "0.65");
    await click("清空列表");
    await click("恢复清空前的列表");
    await shot("manual-lora");
    expected = "<lora:" + next + ":0.65:0.4>";
    console.log("PASS manual LoRA");
  }
  await click("7:12");
  await click("长边 1536");
  for (const [second, up] of [
    [false, false],
    [true, false],
    [false, true],
    [true, true],
  ]) {
    await label("二次采样").setChecked(second);
    await label("放大").setChecked(up);
    if (expected) await label("启用 LoRA").setChecked(second);
    await click("预览生图参数");
    await panel.locator(".sg-plan summary").waitFor({ timeout: 35000 });
    const graph = JSON.parse(await panel.locator("pre").textContent());
    if (expected)
      assert.equal(graph[105].inputs.lora_syntax, second ? expected : "");
    assert.equal(!!graph[106], second);
    assert.equal(!!graph[91], up);
    assert.equal(graph[1].inputs.unet_name, heal);
    assert.equal(graph[130].inputs.width, 896);
    assert.equal(graph[8].inputs.text, "a tea cup on a table");
    assert.equal(
      await button("确认提交 ComfyUI").isEnabled(),
      true,
      await panel.locator(".sg-bottom [role=status]").innerText(),
    );
    console.log("PASS preview", second, up);
    if (fixture && second && up) {
      await click("确认提交 ComfyUI");
      await button("生成图 1").waitFor({ timeout: 18000 });
      await win.locator(".puzzle-hero-frame img").waitFor();
      await click("主图");
      assert.equal(await win.locator(".puzzle-hero-frame img").count(), 0);
      await click("生成图 1");
      console.log("PASS fixture output and switch");
    } else await click("取消预览");
  }
  await shot("generation");
  await click("收起生图");
  await click("生图参数");
  await panel.locator(".sg-model summary").click();
  await model.waitFor({ timeout: 35000 });
  if(expected)await click("编辑权重与存组");
  assert.equal(await model.inputValue(), heal);
  if (expected) assert.equal(await panel.locator(".sl-row").count(), 1);
  assert.equal(
    await label("生图正向提示词").inputValue(),
    "a tea cup on a table",
  );
  await close();
  if (fixture) {
    await start();
    await win.locator(".puzzle-hero-frame img").waitFor();
    await close();
    fixture.close();
    console.log("PASS result after restart");
  }
}
main().catch(async (err) => {
  console.error(
    err,
    errors,
    await win.locator(".stage-gen [role=status]").allTextContents(),
  );
  fixture?.close();
  process.exitCode = 1;
  if (app) {
    await shot("failure").catch(() => {});
    await app.close();
  }
});
