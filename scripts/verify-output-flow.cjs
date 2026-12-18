const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.resolve("test-results/limit-flow-"));
  for (const pack of ["safebooru-v1"]) {
    const src =
        process.env.TK_ILLUSTRATIONS ||
        path.resolve("../TK_Prompt_Canvas_Data/library", pack),
      dst = path.join(data, "library", pack);
    fs.mkdirSync(dst, { recursive: true });
    const catalog = JSON.parse(
      fs.readFileSync(path.join(src, "catalog.json"), "utf8"),
    ).slice(0, 2);
    fs.writeFileSync(path.join(dst, "catalog.json"), JSON.stringify(catalog));
    for (const r of catalog) {
      const f = r.id + "." + r.ext;
      assert(/^\d+\.(jpeg|png|webp)$/.test(f));
      fs.copyFileSync(path.join(src, f), path.join(dst, f));
    }
  }
  const file = path.join(data, "ai/settings.json");
  fs.mkdirSync(path.dirname(file));
  const calls = [];
  const server = require("node:http").createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    calls.push(JSON.parse(raw).max_tokens);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        choices: [
          {
            message: {
              content: ["Clouds", "", "Forest", "", "", "Recovered"][
                calls.length - 1
              ],
            },
            finish_reason: "length",
          },
        ],
        usage: {
          prompt_tokens: 30,
          completion_tokens: 100,
          completion_tokens_details: { reasoning_tokens: 80 },
        },
      }),
    );
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  server.unref();
  fs.writeFileSync(
    file,
    JSON.stringify({
      source: "manual",
      url: "http://127.0.0.1:" + server.address().port + "/v1",
      transport: "api",
      model: "test",
      retryEmptyLength: true,
    }),
  );
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({
    executablePath: env.TK_CANVAS_TEST_EXE,
    args: ["--tk-e2e"],
    env,
  });
  try {
    const w = await app.firstWindow();
    w.setDefaultTimeout(8000);
    await w.waitForFunction(() => window.__canvasRead?.().ready);
    await w
      .getByRole("button", { name: "空白创作", exact: true })
      .press("Enter");
    await w.getByLabel("本次要求", { exact: true }).first().fill("landscape");
    await w.getByRole("tab", { name: /分类素材/ }).press("Enter");
    await w
      .locator('.illustration-shelf button[aria-label^="添加 "]')
      .first()
      .press("Enter");
    for (const text of ["Clouds", "Forest"]) {
      const gen = w.locator(".puzzle-foot-btns .graph-primary").first();
      await gen.press("Enter");
      await w
        .waitForFunction(
          (t) => document.querySelector('[aria-label="编辑结果"]')?.value === t,
          text,
          { timeout: 8000 },
        )
        .catch(async (e) => {
          console.log(
            await w.locator(".puzzle-ok-tag").count(),
            (await w.locator("body").innerText()).slice(0, 400),
            calls,
          );
          throw e;
        });
      console.log(await w.locator(".puzzle-ok-tag").first().innerText(), calls);
      assert.deepEqual(
        calls,
        text === "Clouds" ? [16384] : [16384, 16384, 32768],
      );
    }
    const gen = w.locator(".puzzle-foot-btns .graph-primary").first();
    await gen.press("Enter");
    await w
      .getByText(/已重试一次/)
      .first()
      .waitFor();
    assert.deepEqual(calls, [16384, 16384, 32768, 16384, 32768]);
    await gen.press("Enter");
    await w.waitForFunction(
      () =>
        document.querySelector('[aria-label="编辑结果"]')?.value ===
        "Recovered",
      null,
      { timeout: 8000 },
    );
    assert.equal(calls.length, 6);
    console.log("PASS retry exhausted and manual recovery");
  } finally {
    await app.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
