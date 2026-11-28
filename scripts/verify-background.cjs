const { _electron } = require("playwright"),
  fs = require("node:fs"),
  path = require("node:path"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "background-" + Date.now());
fs.mkdirSync(run, { recursive: true });
let app;
(async () => {
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(run, "data"),
    TK_CANVAS_BACKGROUND_TEST: "1",
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const exe = process.env.TK_CANVAS_TEST_EXE;
  app = await _electron.launch({
    executablePath: exe,
    args: exe ? ["--tk-e2e"] : [root, "--tk-e2e"],
    env,
  });
  const win = await app.firstWindow();
  await win.waitForFunction(() => window.__canvasRead?.().ready);
  await win.waitForTimeout(500);
  const windows = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows().map((w) => ({
      visible: w.isVisible(),
      focused: w.isFocused(),
      focusable: w.isFocusable(),
    })),
  );
  assert(
    windows.length &&
      windows.every((w) => !w.visible && !w.focused && !w.focusable),
  );
  // Electron's native capturer can render an initially hidden packaged window.
  // CDP screenshots may wait indefinitely for that window's first visible frame.
  const rendered = await app.evaluate(async ({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    const capture = await window.capturePage(undefined, {
      stayHidden: true,
      stayAwake: true,
    });
    if (capture.isEmpty())
      throw Error("Hidden renderer produced an empty image");
    if (window.isVisible() || window.isFocused())
      throw Error("Hidden capture changed window visibility or focus");
    return capture.toPNG().toString("base64");
  });
  fs.writeFileSync(
    path.join(run, "hidden-render.png"),
    Buffer.from(rendered, "base64"),
  );
  const closed = app.waitForEvent("close");
  await win.getByRole("button", { name: "关闭", exact: true }).click();
  await closed;
  app = null;
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify({ windows, rendered: true, run }, null, 2),
  );
  console.log(JSON.stringify({ pass: true, windows, run }));
})().catch(async (e) => {
  console.error(e);
  if (app) await app.evaluate(({ app }) => app.exit(1)).catch(() => {});
  process.exitCode = 1;
});
