// Exercise the actual user entry points against the real packaged application.
const { chromium } = require("playwright");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs"),
  path = require("node:path"),
  os = require("node:os"),
  net = require("node:net"),
  crypto = require("node:crypto"),
  assert = require("node:assert/strict");
const root = path.resolve(__dirname, ".."),
  run = path.join(root, "test-results", "launcher-" + Date.now());
fs.mkdirSync(run, { recursive: true });
const digest = (file) =>
  crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
const checks = [],
  errors = [];
let browser;
async function port() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const value = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return value;
}
async function waitFor(fn, timeout = 30000) {
  const until = Date.now() + timeout;
  while (Date.now() < until) {
    try {
      const value = await fn();
      if (value) return value;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error("Launcher did not open the real application within 30 seconds");
}
async function exercise(kind, file) {
  const debugPort = await port(),
    data = path.join(run, kind + " 资料 with spaces"),
    args = [
      "--tk-e2e",
      "--remote-debugging-address=127.0.0.1",
      "--remote-debugging-port=" + debugPort,
      "--data=" + data,
    ],
    env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  // Test a poisoned inherited Node flag and a working directory outside the app.
  const options = { cwd: os.tmpdir(), env, windowsHide: true, stdio: "ignore" };
  let child;
  if (kind === "native") child = spawn(file, args, options);
  else {
    assert(
      !/["&|<>^%!]/.test(file + data),
      "Test shell inputs must be literal fixed paths",
    );
    const parameters = args.map((value) => '"' + value + '"').join(" ");
    const command =
      kind === "shortcut"
        ? 'start "" "' + file + '" ' + parameters
        : '""' + file + '" ' + parameters + '"';
    child = spawn(
      process.env.ComSpec || "C:\\Windows\\System32\\cmd.exe",
      ["/d", "/s", "/c", command],
      { ...options, windowsVerbatimArguments: true },
    );
  }
  child.on("error", (error) => errors.push(String(error)));
  await waitFor(
    async () =>
      (await fetch("http://127.0.0.1:" + debugPort + "/json/version")).ok,
  );
  browser = await chromium.connectOverCDP("http://127.0.0.1:" + debugPort);
  const page = await waitFor(() => browser.contexts()[0]?.pages()[0]);
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.waitForFunction(() => window.__canvasRead?.().ready);
  assert.equal(await page.title(), "TK Prompt Canvas");
  assert.equal(
    await page.evaluate(() => window.__canvasRead().project.assets.length),
    0,
  );
  const expectedVersion = JSON.parse(
    fs.readFileSync(path.join(root, "release/latest.json"), "utf8"),
  ).version;
  assert(
    (await page.locator("footer").textContent()).includes(
      "v" + expectedVersion,
    ),
  );
  // Electron's CDP server lacks Browser.getWindowForTarget. Read the real OS
  // main-window handle instead; this does not invoke or alter the app via UI.
  const packagedExe = JSON.parse(
    fs.readFileSync(path.join(root, "release/latest.json"), "utf8"),
  ).executable.replace(/'/g, "''");
  const windowState = () =>
    JSON.parse(
      execFileSync(
        path.join(
          process.env.WINDIR || "C:\\Windows",
          "System32/WindowsPowerShell/v1.0/powershell.exe",
        ),
        [
          "-NoProfile",
          "-Command",
          `Get-CimInstance Win32_Process -Filter "Name='TK Prompt Canvas.exe'" | Where-Object { $_.ExecutablePath -eq '${packagedExe}' -and $_.CommandLine -like '*--remote-debugging-port=${debugPort}*' -and $_.CommandLine -notlike '*--type=*' } | ForEach-Object { Get-Process -Id $_.ProcessId } | Select-Object Id,MainWindowTitle,@{Name='Handle';Expression={$_.MainWindowHandle.ToInt64()}} | ConvertTo-Json -Compress`,
        ],
        { windowsHide: true, encoding: "utf8" },
      ).trim(),
    );
  const nativeWindow = await waitFor(() => {
    const value = windowState();
    return value.Handle > 0 && value;
  });
  assert(
    nativeWindow.Handle > 0 &&
      nativeWindow.MainWindowTitle === "TK Prompt Canvas",
    "Real OS window must be visible",
  );
  await page.screenshot({ path: path.join(run, kind + ".png") });
  // Reopening the same entry must keep one scene and reuse the current window.
  if (kind === "native") {
    const again = spawn(file, args, options);
    await new Promise((resolve, reject) => {
      again.on("error", reject);
      again.on("exit", (code) =>
        code === 0 ? resolve() : reject(Error("Second launch failed")),
      );
    });
    assert.equal(browser.contexts()[0].pages().length, 1);
    assert.equal(windowState().Handle, nativeWindow.Handle);
  }
  await page.getByRole("button", { name: "关闭", exact: true }).click();
  await waitFor(() => !browser.isConnected());
  browser = null;
  assert(
    fs.existsSync(path.join(data, "recovery.tkcanvas")),
    "Quoted data argument must be preserved and flushed",
  );
  checks.push(
    kind +
      ": real UI, visible window, isolated data, inherited Node flag cleared, save on close",
  );
  console.log("PASS " + kind);
}
(async () => {
  await exercise("native", path.join(root, "TK Prompt Canvas.exe"));
  if (!process.argv.includes("--native-only")) {
    await exercise("cmd", path.join(root, "启动 TK Prompt Canvas.cmd"));
    await exercise(
      "shortcut",
      path.join(os.homedir(), "Desktop", "TK Prompt Canvas.lnk"),
    );
  }
  assert.deepEqual(errors, []);
  const executable = JSON.parse(
    fs.readFileSync(path.join(root, "release/latest.json"), "utf8"),
  ).executable;
  fs.writeFileSync(
    path.join(run, "results.json"),
    JSON.stringify(
      {
        checks,
        errors,
        run,
        executable,
        executableHash: digest(executable),
        launcher: path.join(root, "TK Prompt Canvas.exe"),
        launcherHash: digest(path.join(root, "TK Prompt Canvas.exe")),
      },
      null,
      2,
    ),
  );
  console.log(JSON.stringify({ checks: checks.length, run }));
})().catch(async (error) => {
  console.error(error);
  fs.writeFileSync(path.join(run, "failure.txt"), String(error.stack || error));
  if (browser) {
    const page = browser.contexts()[0]?.pages()[0];
    if (page)
      await page
        .getByRole("button", { name: "关闭", exact: true })
        .click({ timeout: 3000 })
        .catch(() => {});
    await browser.close().catch(() => {});
  }
  process.exitCode = 1;
});
