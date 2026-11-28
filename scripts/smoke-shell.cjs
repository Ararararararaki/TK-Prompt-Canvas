const { _electron } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
(async () => {
  const root = path.resolve(__dirname, ".."),
    result = path.join(root, "test-results");
  fs.mkdirSync(result, { recursive: true });
  const env = {
    ...process.env,
    TK_CANVAS_DATA: path.join(result, "shell-data"),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const app = await _electron.launch({ args: [root], env, timeout: 30000 });
  try {
    const win = await app.firstWindow();
    const errors = [];
    win.on("pageerror", (e) => errors.push(String(e)));
    await win.getByTestId("canvas").waitFor();
    await win
      .getByRole("button", { name: "导入本地图片", exact: true })
      .waitFor();
    console.log(
      await app.evaluate(({ app }) => ({
        version: process.versions,
        data: app.getPath("userData"),
      })),
    );
    console.log(
      await win.evaluate(() => ({
        node: typeof window.require,
        bridge: typeof window.desktop,
        heading: document.querySelector("h2")?.textContent,
      })),
    );
    await win.screenshot({ path: path.join(result, "phase1-shell.png") });
    if (errors.length) throw Error(errors.join("\n"));
    console.log("SHELL PASS");
  } finally {
    await app.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
