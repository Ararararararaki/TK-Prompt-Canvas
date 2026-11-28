const { _electron } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const screenshot = require("./test-capture.cjs");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "test-results");
fs.mkdirSync(output, { recursive: true });
const run = fs.mkdtempSync(
  path.join(output, "model-picker-" + Date.now() + "-"),
);
const settings = path.join(run, "data", "ai", "settings.json");
const live = process.env.TK_CANVAS_MODEL_LIST_LIVE === "1";
const visionSmoke = process.env.TK_CANVAS_MODEL_LIST_VISION_SMOKE === "1";
const checks = [];

async function fixture(env) {
  const requests = [];
  let releaseFirst;
  const firstResponse = new Promise((resolve) => (releaseFirst = resolve));
  let sawFirst;
  const firstRequest = new Promise((resolve) => (sawFirst = resolve));
  const server = http.createServer(async (req, res) => {
    requests.push([req.method, req.url, req.headers.authorization]);
    let data;
    switch (req.url) {
      case "/static/v1/models":
        data = [
          {
            id: "grok-test-vision",
            architecture: { input_modalities: ["text", "image"] },
          },
          { id: "grok-test-vision" },
          { id: "text-only", architecture: { input_modalities: ["text"] } },
          { id: "mime-text", modalities: { input: ["text"] } },
          {
            id: "mime-vision",
            architecture: { input_modalities: [] },
            modalities: { input: ["text", "image/jpeg", "image/png"] },
          },
          ...Array.from({ length: 13 }, (_, i) => ({ id: "model-" + i })),
          {},
          { id: " " },
        ];
        break;
      case "/slow/v1/models":
        sawFirst();
        await firstResponse;
        data = [{ id: "stale-model" }];
        break;
      case "/new/v1/models":
        data = [{ id: "replacement-model" }];
        break;
      case "/empty/v1/models":
        data = [];
        break;
      default:
        res.writeHead(404).end("fixture only");
        return;
    }
    res
      .writeHead(200, { "Content-Type": "application/json" })
      .end(JSON.stringify({ data }));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = "http://127.0.0.1:" + server.address().port;
  env.DSH_HOME = path.join(run, "dsh");
  env.TK_MODEL_LIST_TEST_KEY = "static-test-key";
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
              baseURL: url + "/static/v1",
              apiKeyEnv: "TK_MODEL_LIST_TEST_KEY",
              models: [{ id: "profile-only", name: "静态模型" }],
            },
          },
        },
      },
    ]),
  );
  return {
    url,
    requests,
    firstRequest,
    releaseFirst,
    close() {
      releaseFirst();
      server.close();
      server.closeAllConnections();
    },
  };
}

async function main() {
  fs.mkdirSync(path.dirname(settings), { recursive: true });
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = env.TK_CANVAS_TEST_EXE;
  const mock = live ? null : await fixture(env);
  const formal = live
    ? JSON.parse(
        fs.readFileSync(
          path.join(
            env.TK_CANVAS_LIVE_DATA || path.resolve("test-results/live-data"),
            "ai",
            "settings.json",
          ),
          "utf8",
        ),
      )
    : { provider: "fixture", sessionHeader: "auto" };
  if (live) assert.equal(formal.source + "/" + formal.transport, "dsh/api");
  if (visionSmoke) {
    assert(live && formal.provider === "opencode-go");
    assert(
      fs.existsSync(formal.wdModel),
      "An installed WD14 model is required",
    );
  }
  const initial = JSON.stringify({
    source: "dsh",
    transport: "api",
    provider: formal.provider,
    model: "",
    sessionHeader: formal.sessionHeader || "auto",
    ...(visionSmoke
      ? { wdModel: formal.wdModel, modelDirs: formal.modelDirs }
      : {}),
  });
  fs.writeFileSync(settings, initial);
  let app;
  const errors = [];
  async function launch() {
    app = await _electron.launch({
      executablePath: exe,
      args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
      env,
    });
    const win = await app.firstWindow();
    const handle = await app.browserWindow(win);
    assert(
      await handle.evaluate(
        (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
      ),
    );
    await handle.dispose();
    win.on("pageerror", (error) => errors.push(String(error)));
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    return win;
  }
  async function openVision(win) {
    await win.getByRole("button", { name: "AI 描述助手", exact: true }).click();
    await win.getByRole("button", { name: "视觉反推", exact: true }).click();
    return win.getByTestId("ai-studio");
  }
  try {
    const win = await launch();
    if (visionSmoke) {
      await win.getByRole("button", { name: "场景排版", exact: true }).click();
      const reference = path.join(run, "color-shapes.png");
      const shapes =
        '<svg xmlns="http://www.w3.org/2000/svg" width="384" height="256"><path fill="#e8e0c8" d="M0 0h384v256H0z"/><circle cx="110" cy="128" r="62" fill="#a93638"/><rect x="212" y="71" width="112" height="112" fill="#27689f"/></svg>';
      await require("sharp")(Buffer.from(shapes)).png().toFile(reference);
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = async () => ({
          canceled: false,
          filePaths: [filePath],
        });
      }, reference);
      await win
        .getByRole("button", { name: "导入本地图片", exact: true })
        .click();
      await win.waitForFunction(
        () => window.__canvasRead().project.nodes.length === 1,
      );
    }
    const view = await openVision(win);
    const label = (name) => view.getByLabel(name, { exact: true });
    const button = (name) => view.getByRole("button", { name, exact: true });
    const status = (value) =>
      view.getByRole("status").filter({ hasText: value });
    const picker = label("LLM 模型");
    const options = () =>
      picker
        .locator("option")
        .evaluateAll((rows) =>
          rows.filter((row) => row.value).map((row) => row.value),
        );
    const search = label("搜索连接模型");
    const detect = button("检测连接");
    assert.equal(await picker.inputValue(), "");
    if (mock) assert.deepEqual(await options(), ["profile-only"]);
    await detect.click();
    try {
      await status("连接有效").waitFor({ timeout: 25000 });
    } catch (error) {
      throw Error(
        await view
          .locator(".ai-model-notice")
          .textContent({ timeout: 1000 })
          .catch(() => String(error)),
      );
    }
    const listed = await options();
    assert(listed.length > 0);
    assert.equal(await picker.inputValue(), "");
    const goLive = live && formal.provider === "opencode-go";
    const optionText = (id) =>
      picker.locator(`option[value="${id}"]`).textContent();
    if (goLive) {
      for (const id of ["grok-4.7", "gemini-4-argon"]) {
        assert(listed.includes(id), "Live catalog must list " + id);
        assert.match(await optionText(id), /支持图片/);
      }
      assert.match(await optionText("deepseek-v4-pro"), / · 文本$/);
      checks.push("Real OpenCode Go advertises Grok and Gemini image input");
    }
    const grok = listed.filter((id) => id.toLowerCase().includes("grok"));
    if (listed.length > 12 && grok.length) {
      await search.fill("GROK");
      assert.deepEqual(await options(), grok);
      checks.push("Case-insensitive Grok filtering");
    }
    const picked = grok[0] || listed[0];
    await picker.selectOption(picked);
    assert.equal(await picker.inputValue(), picked);
    assert.equal(fs.readFileSync(settings, "utf8"), initial);
    checks.push(
      "Static API discovery before selecting any model; no automatic save",
    );
    await button("保存设置").click();
    await status("设置已保存").waitFor();
    assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).model, picked);
    checks.push("Selected API model ID saved without manual entry");
    await detect.evaluate((element) =>
      element.scrollIntoView({ block: "center" }),
    );
    await screenshot(app, win, { path: path.join(run, "model-picker.png") });

    if (mock) {
      assert.equal(listed.length, 17);
      assert.deepEqual(grok, ["grok-test-vision"]);
      assert.deepEqual(mock.requests, [
        ["GET", "/static/v1/models", "Bearer static-test-key"],
      ]);
      assert.match(
        await picker.locator("option").last().textContent(),
        /支持图片/,
      );
      await search.clear();
      assert.match(await optionText("mime-vision"), /支持图片/);
      assert.match(await optionText("text-only"), / · 文本$/);
      assert.match(await optionText("mime-text"), / · 文本$/);
      assert.equal(await optionText("model-0"), "model-0");
      checks.push(
        "Static credentials, model deduplication and advertised input capabilities",
      );

      await label("LLM 连接来源").selectOption("manual");
      assert.deepEqual(await options(), [picked]);
      const url = label("LLM API 地址"),
        key = label("LLM API Key");
      await url.fill(mock.url + "/slow/v1");
      await key.fill("old-test-key");
      await detect.click();
      await Promise.race([
        mock.firstRequest,
        view.getByText("连接有效", { exact: true }).waitFor({ timeout: 12000 }),
      ]);
      await url.fill(mock.url + "/new/v1");
      await key.fill("new-test-key");
      mock.releaseFirst();
      await detect.click();
      await status("读到 1 个模型").waitFor();
      assert((await options()).includes("replacement-model"));
      assert(!(await options()).includes("stale-model"));
      assert.deepEqual(mock.requests.slice(1), [
        ["GET", "/slow/v1/models", "Bearer old-test-key"],
        ["GET", "/new/v1/models", "Bearer new-test-key"],
      ]);
      await picker.selectOption("replacement-model");
      assert.equal(JSON.parse(fs.readFileSync(settings, "utf8")).source, "dsh");
      checks.push(
        "Manual credentials and stale model response after switching URL/key",
      );

      await url.fill(mock.url + "/missing/v1");
      await detect.click();
      await status("HTTP 404").waitFor();
      assert.deepEqual(await options(), ["replacement-model"]);
      await url.fill(mock.url + "/empty/v1");
      await detect.click();
      await status("服务未列出模型").waitFor();
      await view.getByText("直连高级设置", { exact: true }).click();
      await label("手动 LLM 模型").fill("manually-entered-id");
      assert.equal(await picker.inputValue(), "manually-entered-id");
      await button("保存设置").click();
      await status("设置已保存").waitFor();
      const saved = JSON.parse(fs.readFileSync(settings, "utf8"));
      assert.equal(saved.source, "manual");
      assert.equal(saved.model, "manually-entered-id");
      checks.push("HTTP error and empty-list handling with manual fallback");
    }
    const reopenId = goLive
      ? "gemini-4-argon"
      : mock
        ? "manually-entered-id"
        : picked;
    const visionJobs = [];
    if (visionSmoke) {
      await search.clear();
      await label("AI 处理范围").selectOption("canvas");
      for (const model of [picked, reopenId]) {
        await picker.selectOption(model);
        const before = await win.evaluate(async () =>
          (await window.desktop.aiJobs()).map(({ id }) => id),
        );
        await view
          .getByRole("button", { name: /^(保存设置并)?开始视觉反推$/ })
          .click();
        const deadline = Date.now() + 115000;
        let job;
        while (Date.now() < deadline) {
          job = await win.evaluate(
            async (previous) =>
              (await window.desktop.aiJobs()).find(
                ({ id }) => !previous.includes(id),
              ),
            before,
          );
          if (job && !["queued", "running"].includes(job.status)) break;
          await delay(1000);
        }
        assert(job, model + " did not start a vision job");
        assert.equal(
          job.status,
          "completed",
          JSON.stringify(job.failures ?? job.error),
        );
        assert.equal(job.model, model);
        assert(job.requests?.some(({ visionCalls }) => visionCalls > 0));
        const description = job.items.find((item) =>
          item.description?.trim(),
        )?.description;
        assert(description, model + " did not return an image description");
        assert.doesNotMatch(description, /"items"\s*:/);
        assert.match(description, /red circle/i);
        assert.match(description, /blue square/i);
        visionJobs.push({ model, description });
        console.log("PASS actual image reversal · " + model);
      }
      await screenshot(app, win, { path: path.join(run, "vision-result.png") });
      checks.push("Actual Grok and Gemini image reversal via the native UI");
    }
    if (goLive) {
      await search.clear();
      await picker.selectOption(reopenId);
      await button("保存设置").click();
      await status("设置已保存").waitFor();
      assert.equal(
        JSON.parse(fs.readFileSync(settings, "utf8")).model,
        reopenId,
      );
    }
    await win.keyboard.press("Escape");
    await view.waitFor({ state: "hidden" });
    await openVision(win);
    assert.equal(await picker.inputValue(), reopenId);
    await app.close();
    app = null;
    const reopened = await openVision(await launch());
    const reopenPicker = reopened.getByLabel("LLM 模型", { exact: true });
    assert.equal(await reopenPicker.inputValue(), reopenId);
    if (goLive) {
      await reopened
        .getByRole("button", { name: "检测连接", exact: true })
        .click();
      await reopened
        .getByRole("status")
        .filter({ hasText: "连接有效" })
        .waitFor({ timeout: 90_000 })
        .catch(async (error) => {
          const notices = await reopened.getByRole("status").allTextContents();
          throw new Error("Model refresh after restart: " + notices.join(" | "), {
            cause: error,
          });
        });
      assert.equal(await reopenPicker.inputValue(), reopenId);
      assert.match(
        await reopenPicker
          .locator('option[value="gemini-4-argon"]')
          .textContent(),
        /支持图片/,
      );
    }
    checks.push(
      "Selected model survives reopening the settings and restarting Canvas",
    );
    assert.deepEqual(errors, []);
    const result = {
      provider: formal.provider,
      live,
      modelCount: listed.length,
      grok,
      picked,
      reopenedModel: reopenId,
      visionJobs,
      checks,
      run,
    };
    fs.writeFileSync(
      path.join(run, "results.json"),
      JSON.stringify(result, null, 2),
    );
    console.log(JSON.stringify(result));
  } finally {
    mock?.close();
    if (app) await app.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
