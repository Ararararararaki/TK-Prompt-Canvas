const { _electron } = require("playwright");
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
(async () => {
  const data = fs.mkdtempSync(path.resolve("test-results/limit-ui-"));
  const file = path.join(data, "ai/settings.json");
  fs.mkdirSync(path.dirname(file));
  fs.writeFileSync(
    file,
    JSON.stringify({
      source: "dsh",
      transport: "api",
      provider: "opencode-go",
      model: "deepseek-v4.1-flash",
    }),
  );
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  for (const [limit, effort, retry, next] of [
    [16384, "low", false, 8192],
    [8192, "off", true, 32768],
    [32768, "low", false, null],
  ]) {
    const app = await _electron.launch({
      executablePath: env.TK_CANVAS_TEST_EXE,
      args: ["--tk-e2e"],
      env,
    });
    try {
      const w = await app.firstWindow();
      w.setDefaultTimeout(9000);
      await w.waitForFunction(() => window.__canvasRead?.().ready);
      const btn = (name) => w.getByRole("button", { name, exact: true });
      await btn("AI 描述助手").press("Enter");
      await btn("视觉反推").press("Enter");
      const input = w.getByLabel("反推出词上限", { exact: true }),
        think = w.getByLabel("LLM 思考强度"),
        check = w.getByLabel(/翻倍重试一次/);
      assert.equal(await input.inputValue(), String(limit));
      assert.equal(await think.inputValue(), effort);
      assert.equal(await check.isChecked(), retry);
      console.log("PASS reopen", limit, effort, retry);
      if (next) {
        await input.fill(String(next));
        await input.blur();
        await think.selectOption(retry ? "low" : "off");
        await check.press("Space");
        await btn("保存设置").click();
        await w.getByText("设置已保存", { exact: true }).first().waitFor();
        const saved = JSON.parse(fs.readFileSync(file));
        assert.equal(saved.outputLimit, next);
        assert.equal(saved.retryEmptyLength, !retry);
      }
    } finally {
      await app.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
