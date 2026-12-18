// Exercise the native gallery UI against deterministic IPC responses.
const fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const { _electron } = require("playwright");
const capture = require("./test-capture.cjs");
async function main() {
  const root = path.resolve(__dirname, ".."),
    run = fs.mkdtempSync(path.join(root, "test-results", "gallery-tags-"));
  console.log(run);
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = env.TK_CANVAS_TEST_EXE;
  const app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  let win;
  try {
    win = await app.firstWindow();
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    assert(
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows().every(
          (w) => !w.isVisible() && !w.isFocused() && !w.isFocusable(),
        ),
      ),
    );
    win.setDefaultTimeout(9000);
    await app.evaluate(({ ipcMain }) => {
      const mock = (name, handler) => {
        ipcMain.removeHandler("tk:" + name);
        ipcMain.handle("tk:" + name, handler);
      };
      global.calls = [];
      let enabled = true;
      mock("gallery-mode", (_, next) => ({
        enabled: (enabled = next ?? enabled),
        running: enabled,
      }));
      mock("gallery-sources", () => [
        { id: "danbooru", label: "D站", searchable: true, numbered: true },
      ]);
      mock("gallery-suggest", () => [{ tag: "blue_sky", count: 12 }]);
      mock("gallery-search", (_, input) => {
        global.calls.push(input.query);
        return {
          items: [
            ["furry", "smile"],
            ["furry_ears", "clouds"],
            ["long_hair", "sky"],
          ].map((tags, i) => ({
            key: String(i + 1).repeat(32),
            tags,
            tagGroups: { 通用: tags },
            width: 300,
            height: 300,
            name: "sample" + i,
          })),
          next: null,
        };
      });
    });
    const btn = (name) => win.getByRole("button", { name, exact: true });
    const open = async () => {
      await btn("画廊").press("Enter");
      await win.locator(".gallery-item").first().waitFor();
    };
    const tiles = win.locator(".gallery-item");
    const calls = () => app.evaluate(() => global.calls);
    const manage = btn("管理屏蔽词");
    const check = async (n) => {
      await win.waitForFunction(
        (n) => document.querySelectorAll(".gallery-item").length === n,
        n,
      );
    };
    await open();
    await check(3);
    await manage.press("Enter");
    await win.getByLabel("输入屏蔽词").fill("FURRY，long hair；furry");
    await btn("添加屏蔽词").press("Enter");
    await check(1);
    assert.equal(await tiles.first().getAttribute("aria-label"), "sample1");
    await win.getByLabel("启用屏蔽").uncheck();
    await check(3);
    await win.getByLabel("启用屏蔽").check();
    await check(1);
    await btn("关闭屏蔽词").press("Enter");
    console.log("PASS exact filters, normalization and on/off");
    const q = win.getByLabel("搜索画廊", { exact: true });
    await q.fill("blue");
    await win
      .getByRole("option", { name: /blue sky/ })
      .first()
      .click();
    await win.waitForTimeout(500);
    console.log(await calls());
    assert.equal((await calls()).at(-1).trim(), "blue_sky");
    await check(1);
    const toggle = btn("悬浮预览");
    if ((await toggle.innerText()).includes("关")) await toggle.press("Enter");
    await tiles.first().hover();
    await win.locator(".gallery-hover").waitFor();
    await btn("clouds").click();
    assert.equal((await calls()).at(-1).trim(), "clouds");
    await tiles.first().hover();
    await btn("屏蔽 furry_ears").click();
    await check(0);
    console.log("PASS immediate suggestions, hover search and block");
    await win.reload();
    await win.waitForFunction(() => window.__canvasRead?.().ready);
    await btn("画廊").press("Enter");
    await win.getByText("当前结果全部命中屏蔽词").waitFor();
    await manage.press("Enter");
    await win.getByTitle("解除屏蔽 furry", { exact: true }).click();
    await check(1);
    await btn("关闭屏蔽词").press("Enter");
    await win.getByLabel("独立画廊").uncheck();
    await win.getByText("随 ComfyUI").waitFor();
    await check(1);
    console.log("PASS reload, unblock and host toggle");
    await q.fill("blue");
    const suggestion = win.getByRole("option", { name: /blue sky/ }).first();
    await suggestion.waitFor();
    const n = (await calls()).length;
    await q.press("Tab");
    await win.waitForTimeout(400);
    assert.equal((await calls()).length, n);
    await q.fill("blu");
    await suggestion.waitFor();
    await q.press("ArrowDown");
    await q.press("Enter");
    await win.waitForTimeout(400);
    assert.equal((await calls()).length, n + 1);
    console.log("PASS Tab autocomplete and Enter single request");
  } catch (e) {
    console.log(
      (await win.locator(".toolkit-gallery").innerText()).slice(0, 300),
    );
    throw e;
  } finally {
    await app.close();
  }
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
