const { _electron } = require("playwright"),
  assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path");
(async () => {
  const data = fs.mkdtempSync(path.resolve("test-results/personal-reopen-"));
  const env = {
    ...process.env,
    TK_CANVAS_BACKGROUND_TEST: "1",
    TK_CANVAS_DATA: data,
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const read = () =>
    JSON.parse(
      fs.readFileSync(path.join(data, "library", "personal.json"), "utf8"),
    );
  for (let i = 0; i < 2; i++) {
    const app = await _electron.launch({
      executablePath: env.TK_CANVAS_TEST_EXE,
      args: env.TK_CANVAS_TEST_EXE ? ["--tk-e2e"] : [process.cwd(), "--tk-e2e"],
      env,
    });
    try {
      const w = await app.firstWindow();
      w.setDefaultTimeout(10000);
      const btn = (name) => w.getByRole("button", { name, exact: true });
      await w.waitForFunction(() => window.__canvasRead?.().ready);
      const target = w.getByRole("tab", { name: /个人库/ });
      if (!i) {
        await btn("空白创作").press("Enter");
        await w.getByRole("tab", { name: /项目卡片/ }).press("Enter");
        await btn("新建卡片").press("Enter");
        await w.getByLabel("素材卡名称").fill("Sun");
        await w.getByLabel("素材卡正文").fill("Bright day");
        await btn("保存卡片").press("Enter");
        await btn("添加 Sun").press("Enter");
        const ref = w.locator(".stage-ref-open").first();
        await ref.click({ button: "right" });
        await btn("存入个人库").press("Enter");
        await w.getByRole("tab", { name: /个人库 1/ }).waitFor();
        await btn("方案更多操作").press("Enter");
        await btn("存组合到个人库").press("Enter");
        await w.getByRole("tab", { name: /个人库 2/ }).waitFor();
        console.log("PASS slot context and group more");
      } else {
        await target.press("Enter");
        await w.getByRole("tab", { name: /个人库 2/ }).waitFor();
        const tile = w
          .locator(".material-tile")
          .filter({ hasText: "Sun" })
          .first();
        await tile.click({ button: "right" });
        await btn("编辑卡片").press("Enter");
        await w.getByLabel("素材卡正文").fill("Changed");
        await btn("保存卡片").press("Enter");
        await w.getByLabel("素材卡正文").waitFor({ state: "hidden" });
        assert.equal(
          read().find((r) => r.card.name === "Sun").card.text,
          "Changed",
        );
        assert.equal(
          await w.evaluate(
            () =>
              window
                .__canvasRead()
                .project.materials.find((c) => c.name === "Sun").text,
          ),
          "Bright day",
        );
        console.log("PASS full restart and edit isolation");
      }
    } finally {
      await app.close();
    }
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
